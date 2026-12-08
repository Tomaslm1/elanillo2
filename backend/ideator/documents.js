/**
 * Documentos Markdown finales (EPIC 8, Sprint 10):
 *  - SPECIFICATION: especificación del producto (problema, usuarios, MVP,
 *    reglas de negocio, datos, servicios, interfaz).
 *  - ARCHITECTURE: arquitectura definitiva (tecnologías, BD, backend,
 *    frontend, auth/autorización, despliegue, operación).
 *
 * La IA redacta el cuerpo y el sistema agrega anexos DETERMINÍSTICOS
 * (SQL, endpoints, pantallas, variables de entorno) para que cada documento
 * sea autocontenido: una IA externa sin contexto debería poder implementarlo.
 */
const { erDiagram, navigationMap, sqlSchema } = require('./diagrams');
const { briefBlock } = require('./engine');
const { SCENARIOS } = require('./architectureScenarios');
const { STAGES } = require('./stages');
const { assumptionsMarkdown } = require('./assumptions');
const { buildTestPlan, testPlanMarkdown } = require('./testPlan');

/** Encabezado fijo: cómo debe usar este documento una IA que no participó en la conversación. */
function implementerNotes(kind) {
  return [
    '> **Instrucciones para quien implemente (persona o IA):**',
    '> 1. Este documento es autocontenido: no existe otra conversación ni contexto. Las decisiones aquí escritas ya fueron aprobadas por el equipo.',
    '> 2. Implementa **solo** lo que está dentro del MVP. Lo marcado como fuera del MVP no se construye.',
    '> 3. Respeta **exactamente** los nombres de tablas, columnas, rutas, códigos de estado y roles de los anexos: son el contrato entre frontend, backend y base de datos.',
    '> 4. La tabla de **Supuestos** registra decisiones tomadas sin información completa: trátalas como decisiones vigentes.',
    `> 5. ${kind === 'SPECIFICATION' ? 'El Anexo F (**pruebas unitarias y funcionales**) y el Anexo H (**criterios de aceptación**) definen cuándo está terminado: cada caso debe quedar cubierto por una prueba automatizada.' : 'La especificación del producto (documento hermano) define el qué; este documento define el cómo.'}`,
    '> 6. Si algo no está especificado, elige la opción más simple que sea coherente con estas decisiones y déjala anotada en el README.',
    '> 7. El anexo de **Observaciones abiertas** lista mejoras que la revisión final recomendó y el equipo no aplicó (no bloquean): considéralas al implementar, sin contradecir lo aprobado. Las marcadas **[Contradicción pendiente]** quedaron sin resolver al cerrar la revisión: resuélvelas al implementar siguiendo la corrección recomendada.',
  ].join('\n');
}

const TITLES = { SPECIFICATION: 'Especificación del producto', ARCHITECTURE: 'Arquitectura definitiva' };

function endpointsTable(api) {
  const rows = api.endpoints.map((e) => {
    const auth = e.requiresAuth ? 'Sí' : 'No';
    const authz = [e.roles.length ? `roles: ${e.roles.join(', ')}` : '', e.requiresMembership ? 'membresía' : '', e.authorization]
      .filter(Boolean)
      .join('; ');
    const codes = e.responses.map((r) => r.status).join(', ');
    return `| ${e.method} | \`${api.baseUrl}${e.path}\` | ${e.summary.replace(/\|/g, '/')} | ${auth} | ${authz.replace(/\|/g, '/') || '—'} | ${codes} |`;
  });
  return ['| Método | Ruta | Operación | Auth | Autorización | Códigos |', '|---|---|---|---|---|---|', ...rows].join('\n');
}

function endpointDetails(api) {
  return api.endpoints
    .map((e) => {
      const p = (list, title) =>
        list.length
          ? `**${title}:**\n${list.map((x) => `- \`${x.name}\` (${x.type}${x.required ? ', obligatorio' : ''})${x.description ? ` — ${x.description}` : ''}${x.validation ? ` · Validación: ${x.validation}` : ''}`).join('\n')}`
          : '';
      return [
        `#### ${e.method} ${api.baseUrl}${e.path}`,
        e.summary,
        p(e.params.path, 'Parámetros de ruta'),
        p(e.params.query, 'Query'),
        p(e.params.headers, 'Headers'),
        p(e.params.body, 'Body'),
        `**Respuestas:**\n${e.responses.map((r) => `- \`${r.status}\` ${r.description}`).join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    })
    .join('\n\n');
}

function screensAppendix(fe) {
  return fe.screens
    .map(
      (s) =>
        `#### ${s.name}\n${s.purpose}\n\n- Roles: ${s.roles.join(', ') || 'todos'}\n- Endpoints: ${s.endpoints.join(', ') || '—'}\n- Mockup (de arriba a abajo): ${s.components.map((c) => `[${c.type}] ${c.label}`).join(' → ')}${s.roleVariants.length ? `\n- Diferencias por rol: ${s.roleVariants.map((v) => `${v.role}: ${v.differences}`).join('; ')}` : ''}`
    )
    .join('\n\n');
}

const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\n+/g, ' ');

function useCasesAppendix(mvp) {
  const featName = (id) => mvp.features.find((f) => f.id === id)?.name;
  return (mvp.useCases || [])
    .map((u) =>
      [
        `#### ${u.code ? `${u.code} — ` : ''}${u.name}`,
        `- **Actor:** ${u.actor || '—'}${featName(u.featureId) ? ` · **Funcionalidad:** ${featName(u.featureId)}` : ''}`,
        `- **Precondición:** ${u.preconditions || '—'}`,
        u.steps.length ? `- **Pasos:**\n${u.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}` : '',
        `- **Resultado:** ${u.result || '—'}`,
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');
}

function acceptanceAppendix(mvp) {
  const featName = (id) => mvp.features.find((f) => f.id === id)?.name || 'General';
  return [
    '| Código | Funcionalidad | Qué se verifica | Resultado esperado |',
    '|---|---|---|---|',
    ...(mvp.acceptanceCriteria || []).map((c) => `| ${cell(c.code) || '—'} | ${cell(featName(c.featureId))} | ${cell(c.criterion)} | ${cell(c.expected)} |`),
  ].join('\n');
}

function capabilitiesAppendix(arch) {
  const { CAPABILITIES } = STAGES.find((s) => s.key === 'ARCHITECTURE');
  return [
    '| Capacidad | Decisión |',
    '|---|---|',
    ...Object.entries(CAPABILITIES).map(([k, c]) => `| ${c.label} | ${cell(arch.capabilities?.[k]) || '_Sin definir_'} |`),
  ].join('\n');
}

function openIssuesAppendix(openIssues) {
  const list = (openIssues || []).filter((i) => i && i.message);
  if (!list.length) return '_La revisión final no dejó observaciones abiertas._';
  const title = (k) => STAGES.find((s) => s.key === k)?.title || k;
  return list
    .map((i, n) => {
      const fixes = (i.fixes || []).map((f) => `   - **${title(f.stage)}:** ${f.change}`).join('\n');
      const tag = i.severity === 'error' ? '**[Contradicción pendiente]** ' : '';
      return `${n + 1}. ${tag}${i.message}${fixes ? `\n   - Corrección recomendada:\n${fixes.replace(/^ {3}- /gm, '     - ')}` : ''}`;
    })
    .join('\n');
}

function appendix(kind, approved, openIssues) {
  const mvp = approved.MVP?.data;
  const db = approved.DATABASE?.data;
  const api = approved.API?.data;
  const fe = approved.FRONTEND?.data;
  const arch = approved.ARCHITECTURE?.data;

  if (kind === 'SPECIFICATION') {
    return [
      '## Anexo A — Esquema SQL (PostgreSQL)',
      db ? '```sql\n' + sqlSchema(db) + '\n```' : '_Sin modelo aprobado._',
      '## Anexo B — Diagrama entidad-relación',
      db ? '```mermaid\n' + erDiagram(db) + '\n```' : '',
      '## Anexo C — Endpoints',
      api ? `${endpointsTable(api)}\n\n${endpointDetails(api)}` : '_Sin API aprobada._',
      '## Anexo D — Pantallas y navegación',
      fe ? `${screensAppendix(fe)}\n\n\`\`\`mermaid\n${navigationMap(fe)}\n\`\`\`` : '_Sin frontend aprobado._',
      '## Anexo E — Supuestos asumidos durante la definición',
      assumptionsMarkdown(approved, STAGES),
      '## Anexo F — Pruebas unitarias y funcionales',
      testPlanMarkdown(buildTestPlan(approved)),
      '## Anexo G — Casos de uso',
      mvp?.useCases?.length ? useCasesAppendix(mvp) : '_Sin casos de uso aprobados._',
      '## Anexo H — Criterios de aceptación',
      mvp?.acceptanceCriteria?.length ? acceptanceAppendix(mvp) : '_Sin criterios de aceptación aprobados._',
      '## Anexo I — Observaciones abiertas de la revisión final',
      openIssuesAppendix(openIssues),
    ].join('\n\n');
  }

  const sc = SCENARIOS.find((s) => s.id === arch?.selectedId);
  return [
    '## Anexo A — Stack seleccionado',
    sc
      ? `| Capa | Tecnología |\n|---|---|\n| Base de datos | ${sc.database} |\n| Backend | ${sc.backend} |\n| Frontend | ${sc.frontend} |\n| Comunicación | ${sc.communication} |`
      : '_Sin escenario seleccionado._',
    '## Anexo B — Variables de entorno',
    arch?.operations.envVars.length
      ? `| Variable | Descripción |\n|---|---|\n${arch.operations.envVars.map((v) => `| \`${v.name}\` | ${v.description} |`).join('\n')}`
      : '_No definidas._',
    '## Anexo C — Modelo de datos (DDL)',
    db ? '```sql\n' + sqlSchema(db) + '\n```' : '',
    '## Anexo D — Endpoints',
    api ? endpointsTable(api) : '',
    '## Anexo E — Supuestos asumidos durante la definición',
    assumptionsMarkdown(approved, STAGES),
    '## Anexo F — Capacidades del sistema',
    arch ? capabilitiesAppendix(arch) : '_Sin arquitectura aprobada._',
    '## Anexo G — Observaciones abiertas de la revisión final',
    openIssuesAppendix(openIssues),
  ].join('\n\n');
}

function buildDocumentMessages(kind, project, approved) {
  const data = Object.entries(approved)
    .map(([k, v]) => `### ${k}\n${JSON.stringify(v.data)}`)
    .join('\n\n');
  const sc = SCENARIOS.find((s) => s.id === approved.ARCHITECTURE?.data.selectedId);

  const structure =
    kind === 'SPECIFICATION'
      ? `# ${project.name} — ${TITLES.SPECIFICATION}
## 1. Resumen
## 2. Problema, contexto y necesidad
## 3. Usuarios objetivo (características y expectativas)
## 4. Resultados esperados y métricas de éxito
## 5. Alcance del MVP (dentro / fuera, con prioridad)
## 6. Recorrido principal
## 7. Casos de uso (resumen: qué cubre cada uno y cómo se relacionan; el detalle paso a paso está en el Anexo G)
## 8. Requisitos funcionales
## 9. Reglas de negocio
## 10. Integraciones
## 11. Casos borde y comportamiento esperado
## 12. Modelo de datos (explicación de cada entidad y relación)
## 13. Servicios / API (explicación de recursos, autenticación vs autorización)
## 14. Interfaz (pantallas, roles y navegación)
## 15. Criterios de aceptación del MVP (cómo se verifica que el MVP está terminado; la tabla completa está en el Anexo H)
## 16. Datos de prueba (conjunto ficticio con el que se verifican los casos de uso y los criterios; si el documento base trae uno, transcríbelo con sus identificadores)
## 17. Estrategia de pruebas (frameworks sugeridos según la arquitectura, qué se cubre con pruebas unitarias y qué con funcionales; los casos concretos están en el Anexo F)`
      : `# ${project.name} — ${TITLES.ARCHITECTURE}
## 1. Resumen de la arquitectura elegida y por qué (vs. las otras 4 evaluadas)
## 2. Componentes y comunicación (incluye diagrama \`mermaid\` flowchart)
## 3. Base de datos
## 4. Backend
## 5. Frontend
## 6. Autenticación, sesión/token, SSO y autorización
## 7. Archivos (almacenamiento, autorización de descarga, validación)
## 8. Tareas de fondo y notificaciones (planificador o cola, reintentos, qué pasa si fallan)
## 9. IA y servicios externos (proveedor, datos enviados, límites, manejo de fallas)
## 10. Generación de documentos y enlaces compartidos (PDF, vencimiento, revocación)
## 11. Concurrencia, versiones e idempotencia
## 12. Protección de datos (cifrado, respaldo, retención, eliminación)
## 13. Docker y despliegue
## 14. Ambientes y variables de entorno
## 15. Observabilidad (logs, métricas, alertas)
## 16. Seguridad
## 17. Pruebas automatizadas y CI (frameworks, cómo se corren, qué corre en cada push)
## 18. Riesgos técnicos y decisiones abiertas
## 19. Pasos para levantar el proyecto desde cero`;

  return [
    {
      role: 'system',
      content: `Eres un arquitecto de software que redacta documentación técnica en español. Escribe un documento Markdown AUTOCONTENIDO: quien lo lea (incluida una IA sin acceso a conversaciones previas) debe poder implementar el producto solo con este documento. Usa exclusivamente las decisiones aprobadas que se entregan; no inventes funcionalidades (la única excepción son los datos de prueba, que puedes tomar del documento base del cliente si existe). Si una sección no tiene decisiones aprobadas que la respalden, dilo en una línea ("No definido en las etapas aprobadas") en vez de rellenarla. Sé concreto (nombres de tablas, rutas, roles reales). Prefiere precisión a extensión: cada sección debe contener decisiones verificables, no relleno. Cuando una decisión venga de un supuesto (campo "assumptions"), dilo explícitamente.${sc ? `\nArquitectura seleccionada: ${sc.name} — BD: ${sc.database}; Backend: ${sc.backend}; Frontend: ${sc.frontend}; Comunicación: ${sc.communication}.` : ''}
Devuelve SOLO el Markdown con esta estructura (los anexos con SQL y tablas completas los agrega el sistema después, no los repitas):
${structure}`,
    },
    {
      role: 'user',
      content: `Decisiones aprobadas del proyecto "${project.name}":\n\n${data}${project.brief ? `\n\nComo referencia del caso (para contexto, ejemplos y terminología; las decisiones aprobadas mandan si difieren):${briefBlock(project)}` : ''}`,
    },
  ];
}

function assemble(kind, body, approved, openIssues = []) {
  let text = body.trim();
  // Las instrucciones van justo después del título (o al inicio si la IA no puso título)
  const firstLine = text.split('\n')[0];
  text = /^#\s/.test(firstLine)
    ? `${firstLine}\n\n${implementerNotes(kind)}\n${text.slice(firstLine.length)}`
    : `${implementerNotes(kind)}\n\n${text}`;
  return `${text}\n\n---\n\n${appendix(kind, approved, openIssues)}\n`;
}

module.exports = { TITLES, buildDocumentMessages, assemble, endpointsTable, implementerNotes };
