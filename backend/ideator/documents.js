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
const { code } = require('./util');
const tag = (id) => (code(id) ? `${code(id)} · ` : '');

/** Encabezado fijo: cómo debe usar este documento una IA que no participó en la conversación. */
function implementerNotes(kind, approved = {}) {
  const baseUrl = approved.API?.data?.baseUrl;
  return [
    '> **Instrucciones para quien implemente (persona o IA):**',
    '> 1. Este documento y su hermano (' + (kind === 'SPECIFICATION' ? 'Arquitectura definitiva' : 'Especificación del producto') + ') se entregan juntos y son la única fuente: no existe otra conversación ni otro documento. Las decisiones aquí escritas ya fueron aprobadas por el equipo.',
    '> 2. Implementa **solo** lo que está dentro del MVP. Lo marcado como fuera del MVP no se construye.',
    '> 3. Respeta **exactamente** los nombres de tablas, columnas, rutas, códigos de estado y roles de los anexos: son el contrato entre frontend, backend y base de datos.',
    '> 4. La tabla de **Supuestos** registra decisiones tomadas sin información completa: trátalas como decisiones vigentes.',
    `> 5. ${kind === 'SPECIFICATION' ? 'El Anexo F (**pruebas unitarias y funcionales**) y el Anexo H (**criterios de aceptación**) definen cuándo está terminado: cada caso debe quedar cubierto por una prueba automatizada.' : 'La especificación del producto (documento hermano) define el qué; este documento define el cómo.'}`,
    '> 6. Si algo no está especificado, elige la opción más simple que sea coherente con estas decisiones y déjala anotada en el README.',
    '> 7. El anexo de **Observaciones abiertas** lista mejoras que la revisión final recomendó y el equipo no aplicó (no bloquean): considéralas al implementar, sin contradecir lo aprobado.',
    ...(baseUrl ? [`> 8. Todas las rutas de la API cuelgan de \`${baseUrl}\` (sin otro prefijo ni versión adicional).`] : []),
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
    return `| ${code(e.id) || '—'} | ${e.method} | \`${api.baseUrl}${e.path}\` | ${e.summary.replace(/\|/g, '/')} | ${auth} | ${authz.replace(/\|/g, '/') || '—'} | ${codes} |`;
  });
  return ['| ID | Método | Ruta | Operación | Auth | Autorización | Códigos |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}

/** Cómo se llaman los campos del JSON respecto de las columnas, según el estilo que el equipo ya aprobó en los parámetros. */
function namingRule(api) {
  const names = api.endpoints.flatMap((e) => ['body', 'query'].flatMap((w) => (e.params?.[w] || []).map((p) => p.name)));
  const camel = names.filter((n) => /[a-z][A-Z]/.test(n));
  const snake = names.filter((n) => /[a-z]_[a-z]/.test(n));
  if (camel.length > snake.length) {
    const ex = camel[0];
    const col = ex.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    return `Nombres en el JSON: **camelCase** (como \`${ex}\`); las columnas del Anexo A están en snake_case y se mapean 1:1 (\`${col}\` ↔ \`${ex}\`). \`204\` no lleva cuerpo.`;
  }
  return 'Nombres en el JSON: los mismos de las columnas del Anexo A (snake_case). `204` no lleva cuerpo.';
}

/**
 * Contrato común a todos los endpoints: lo que el equipo aprobó en "auth"
 * (esquema y reglas transversales: formato de error, paginación,
 * idempotencia…) va tal cual; solo se agregan valores por defecto para lo
 * que el equipo NO definió, así quien implemente no inventa un formato por ruta.
 */
function apiConventions(api) {
  const approvedText = `${api.auth?.scheme || ''} ${api.auth?.description || ''}`;
  const definesErrors = /error\s*[=:{(]|formato de error|cuerpo de error/i.test(approvedText);
  return [
    '**Contrato común a todos los endpoints** (aplica salvo que un endpoint diga otra cosa):',
    `- Todas las rutas cuelgan de \`${api.baseUrl}\`.`,
    api.auth?.scheme ? `- Autenticación: ${cell(api.auth.scheme)}` : '',
    api.auth?.description ? `- Reglas transversales aprobadas: ${cell(api.auth.description)}` : '',
    `- ${namingRule(api)}`,
    definesErrors ? '' : '- Error (4xx/5xx): `{ "error": "mensaje legible", "code": "IDENTIFICADOR_ESTABLE", "fields": { "campo": "motivo" } }`; `fields` solo en errores de validación (400/422).',
  ]
    .filter(Boolean)
    .join('\n');
}

function endpointDetails(api) {
  return api.endpoints
    .map((e) => {
      const p = (list, title) =>
        list.length
          ? `**${title}:**\n${list.map((x) => `- \`${x.name}\` (${x.type}${x.required ? ', obligatorio' : ''})${x.description ? ` — ${x.description}` : ''}${x.validation ? ` · Validación: ${x.validation}` : ''}`).join('\n')}`
          : '';
      return [
        `#### ${tag(e.id)}${e.method} ${api.baseUrl}${e.path}`,
        e.summary,
        e.entity ? `**Tabla principal:** \`${e.entity}\` (Anexo A)` : '',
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
        `#### ${tag(s.id)}${s.name}\n${s.purpose}\n\n- Roles: ${s.roles.join(', ') || 'todos'}\n- Endpoints: ${s.endpoints.join(', ') || '—'}\n- Mockup (de arriba a abajo): ${s.components.map((c) => `[${c.type}] ${c.label}`).join(' → ')}${s.roleVariants.length ? `\n- Diferencias por rol: ${s.roleVariants.map((v) => `${v.role}: ${v.differences}`).join('; ')}` : ''}`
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
        u.steps.length ? `- **Pasos:**\n${u.steps.map((s, i) => `  ${i + 1}. ${String(s).replace(/^\s*(?:paso\s*)?\d+[.)-]\s*/i, '')}`).join('\n')}` : '',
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

/** Texto APROBADO de funcionalidades, requisitos, reglas e integraciones, con sus códigos (el cuerpo lo resume y remite aquí). */
function requirementsAppendix(mvp) {
  const r = mvp.requirements || {};
  const PRIO = { MUST: 'Imprescindible', SHOULD: 'Importante', COULD: 'Deseable', WONT: 'Fuera del MVP' };
  const list = (items, fmt) => (items?.length ? items.map(fmt).join('\n') : '_Ninguno._');
  return [
    '### J.0 Recorrido principal',
    (mvp.mainFlow || []).length ? mvp.mainFlow.map((p, i) => `${i + 1}. ${code(p.id) ? `**${code(p.id)}** ` : ''}${p.actor ? `${cell(p.actor)}: ` : ''}${cell(p.action)}`).join('\n') : '_Sin recorrido aprobado._',
    '### J.1 Funcionalidades',
    ['| ID | Funcionalidad | Prioridad | Descripción |', '|---|---|---|---|', ...(mvp.features || []).map((f) => `| ${f.id} | ${cell(f.name)} | ${PRIO[f.priority] || cell(f.priority)} | ${cell(f.description)} |`)].join('\n'),
    '### J.2 Requisitos funcionales',
    list(r.functional, (x) => `- **${x.id}** ${cell(x.description)}`),
    '### J.3 Reglas de negocio',
    list(r.businessRules, (x) => `- **${x.id}** ${cell(x.description)}`),
    '### J.4 Integraciones',
    list(r.integrations, (x) => `- **${x.id}${x.name ? ` · ${cell(x.name)}` : ''}** ${cell(x.purpose || x.description)}`),
    '### J.5 Requisitos no funcionales',
    r.nonFunctional?.length
      ? ['| ID | Categoría | Requisito | Métrica / umbral |', '|---|---|---|---|', ...r.nonFunctional.map((x) => `| ${x.id} | ${cell(x.category) || '—'} | ${cell(x.description)} | ${cell(x.metric) || '—'} |`)].join('\n')
      : '_No se registraron en la etapa MVP; ver la sección 10b del cuerpo._',
  ].join('\n\n');
}

/** Texto APROBADO de autenticación y operación de la arquitectura. */
function operationsAppendix(arch) {
  const row = (label, v) => ((Array.isArray(v) ? v.length : v) ? `| ${label} | ${cell(Array.isArray(v) ? v.join(', ') : v)} |` : '');
  return [
    '| Tema | Decisión aprobada |',
    '|---|---|',
    row('Identidad', arch.auth?.identity),
    row('Sesión / token', arch.auth?.session),
    row('Permisos y roles', arch.auth?.permissions),
    row('SSO', arch.auth?.sso),
    row('Docker', arch.operations?.docker),
    row('Despliegue', arch.operations?.deployment),
    row('Ambientes', arch.operations?.environments),
    row('Observabilidad', arch.operations?.observability),
  ]
    .filter(Boolean)
    .join('\n');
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
      return `${n + 1}. ${i.message}${fixes ? `\n   - Corrección recomendada:\n${fixes.replace(/^ {3}- /gm, '     - ')}` : ''}`;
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
      '## Anexo B — Diagrama entidad-relación (solo relaciones; las columnas están en el Anexo A)',
      db ? '```mermaid\n' + erDiagram(db, { attributes: false }) + '\n```' : '',
      '## Anexo C — Endpoints',
      api ? `${apiConventions(api)}\n\n${endpointsTable(api)}\n\n${endpointDetails(api)}` : '_Sin API aprobada._',
      '## Anexo D — Pantallas y navegación',
      fe ? `${screensAppendix(fe)}\n\n\`\`\`mermaid\n${navigationMap(fe)}\n\`\`\`` : '_Sin frontend aprobado._',
      '## Anexo E — Supuestos asumidos durante la definición',
      assumptionsMarkdown(approved, STAGES),
      '## Anexo F — Pruebas unitarias y funcionales',
      testPlanMarkdown(buildTestPlan(approved), { compact: true }),
      '## Anexo G — Casos de uso',
      mvp?.useCases?.length ? useCasesAppendix(mvp) : '_Sin casos de uso aprobados._',
      '## Anexo H — Criterios de aceptación',
      mvp?.acceptanceCriteria?.length ? acceptanceAppendix(mvp) : '_Sin criterios de aceptación aprobados._',
      '## Anexo I — Observaciones abiertas de la revisión final',
      openIssuesAppendix(openIssues),
      '## Anexo J — Funcionalidades, requisitos, reglas de negocio e integraciones (texto aprobado)',
      mvp ? requirementsAppendix(mvp) : '_Sin MVP aprobado._',
    ].join('\n\n');
  }

  const sc = SCENARIOS.find((s) => s.id === arch?.selectedId);
  return [
    '## Anexo A — Stack seleccionado',
    sc
      ? `Escenario base: **${sc.name}**. Es el punto de partida: las decisiones aprobadas de este documento y de la especificación lo precisan y **mandan si difieren**${api ? ` (por ejemplo, la API vive bajo \`${api.baseUrl}\`)` : ''}.\n\n| Capa | Tecnología |\n|---|---|\n| Base de datos | ${sc.database} |\n| Backend | ${sc.backend} |\n| Frontend | ${sc.frontend} |\n| Comunicación | ${sc.communication} |`
      : '_Sin escenario seleccionado._',
    '## Anexo B — Variables de entorno',
    arch?.operations.envVars.length
      ? `| Variable | Descripción |\n|---|---|\n${arch.operations.envVars.map((v) => `| \`${v.name}\` | ${v.description} |`).join('\n')}`
      : '_No definidas._',
    '## Anexo B.1 — Autenticación y operación (texto aprobado)',
    arch ? operationsAppendix(arch) : '_Sin arquitectura aprobada._',
    '## Anexo C — Capacidades del sistema',
    arch ? capabilitiesAppendix(arch) : '_Sin arquitectura aprobada._',
    '## Anexo D — Contratos que viven en la Especificación del producto',
    [
      'Para que exista **una sola fuente de verdad**, estos contratos no se repiten aquí; están en la Especificación del producto, que se entrega junto con este documento:',
      `- **Esquema SQL completo** (tablas, columnas, claves, índices, ON DELETE): Anexo A${db ? ` — ${db.entities.length} tablas: ${db.entities.map((e) => `\`${e.name}\``).join(', ')}.` : '.'}`,
      `- **Endpoints** (ruta, roles, parámetros, validaciones y códigos de respuesta): Anexo C${api ? ` — ${api.endpoints.length} endpoints bajo \`${api.baseUrl}\`.` : '.'}`,
      '- **Supuestos** asumidos durante la definición: Anexo E.',
      '- **Observaciones abiertas** de la revisión final: Anexo I.',
    ].join('\n'),
  ].join('\n\n');
}

function buildDocumentMessages(kind, project, approved) {
  const data = Object.entries(approved)
    .map(([k, v]) => `### ${k}\n${JSON.stringify(v.data)}`)
    .join('\n\n');
  const sc = SCENARIOS.find((s) => s.id === approved.ARCHITECTURE?.data.selectedId);
  const api = approved.API?.data;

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
## 8. Requisitos funcionales (agrupados por funcionalidad, citando los RF; el texto literal está en el Anexo J)
## 9. Reglas de negocio (cómo se agrupan, cómo interactúan y qué conflictos resuelven, citando los RN; el texto literal de cada regla está en el Anexo J: no lo copies)
## 10. Integraciones (citando los INT; el detalle está en el Anexo J)
## 10b. Requisitos no funcionales (si el Anexo J.5 los trae, resúmelos y remite; si NO, transcribe aquí, con su código y su métrica, los que defina el documento base del cliente — es obligatorio si en cualquier parte del documento citas un código RNF)
## 11. Casos borde y comportamiento esperado
## 12. Modelo de datos (cómo se agrupan y relacionan las tablas y por qué, citando los BD; las columnas y TODAS las restricciones, incluidas las de cada descripción, están en el SQL del Anexo A: no las repitas)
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
## 6. Autenticación, sesión/token, SSO y autorización (explica el flujo completo; el texto aprobado está en el Anexo B.1)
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
      content: `Eres un arquitecto de software que redacta documentación técnica en español. Escribe un documento Markdown AUTOCONTENIDO: quien lo lea (incluida una IA sin acceso a conversaciones previas) debe poder implementar el producto solo con este documento. Usa exclusivamente las decisiones aprobadas que se entregan; no inventes funcionalidades (la única excepción son los datos de prueba, que puedes tomar del documento base del cliente si existe). Si una sección no tiene decisiones aprobadas que la respalden, dilo en una línea ("No definido en las etapas aprobadas") en vez de rellenarla. Sé concreto (nombres de tablas, rutas, roles reales). Prefiere precisión a extensión: cada sección debe contener decisiones verificables, no relleno. Cuando una decisión venga de un supuesto (campo "assumptions"), dilo explícitamente.
REGLAS DEL ENTREGABLE (la IA que implementa SOLO recibe estos dos documentos):
- No cites secciones del documento base ("§", "§§8.2", "documento base") ni menciones etapas, conversaciones o la herramienta con que se definió: escribe directamente el contenido de la decisión.
- Usa exactamente los nombres de tablas, columnas, rutas, roles y códigos (RN, API, CU, CA...) de los datos aprobados; no inventes abreviaturas ni alias de rutas.${api ? `\n- La API vive bajo \`${api.baseUrl}\`: no propongas otro prefijo ni versión (nada de "/v1" si no está aprobado).` : ''}
- Todo código que cites (RNF, datos de prueba, usuarios de prueba…) debe quedar DEFINIDO dentro de este documento: si no está en los datos aprobados, transcribe su contenido desde el documento base en la sección que corresponda; nunca dejes un código sin definir.
- No repitas tablas que el sistema agrega como anexos (SQL, lista de endpoints, pruebas, supuestos): explica y remite al anexo o al código.
- Si dos datos aprobados no calzan, quédate con el más reciente/específico y dilo en una línea en "Riesgos" o "Decisiones abiertas"; no dejes las dos versiones.${sc ? `\nArquitectura seleccionada: ${sc.name} — BD: ${sc.database}; Backend: ${sc.backend}; Frontend: ${sc.frontend}; Comunicación: ${sc.communication}.` : ''}
Devuelve SOLO el Markdown con esta estructura (los anexos con SQL y tablas completas los agrega el sistema después, no los repitas):
${structure}`,
    },
    {
      role: 'user',
      content: `Decisiones aprobadas del proyecto "${project.name}":\n\n${data}${project.brief ? `\n\nComo referencia del caso (para contexto, ejemplos y terminología; las decisiones aprobadas mandan si difieren):${briefBlock(project)}` : ''}`,
    },
  ];
}

/**
 * Quita las citas al documento base del cliente ("§§8.2, 13", "documento
 * base, §4"): sirven al equipo durante la conversación, pero la IA que
 * implementa nunca recibe ese documento, así que en el entregable quedan
 * como referencias rotas. El contenido citado ya está escrito en el texto.
 */
const REF = '§§?\\s?\\d+(?:\\.\\d+)*(?:\\s*(?:,|y|o|–|-)\\s*\\d+(?:\\.\\d+)*)*';
function stripSourceRefs(md) {
  return String(md)
    .replace(/\s*[^.\s|][^.\n|]*\breferencias\s+`?§`?[^\n|]*?\.(?=\s|$)/gi, '')
    .replace(/\s*\(([^()|\n]*§§?\s?\d[^()|\n]*)\)/g, (_, inner) => {
      const keep = inner.split(/\s*;\s*/).filter((part) => !/§§?\s?\d|documento base/i.test(part));
      return keep.length ? ` (${keep.join('; ')})` : '';
    })
    .replace(new RegExp(`,?\\s*(?:de|en|con|sobre|según|ver|y)\\s+(?:el\\s+|la\\s+|los\\s+)?(?:documento base,?\\s*)?${REF}`, 'g'), '')
    .replace(new RegExp(`(^|[.:|]\\s*)${REF}`, 'gm'), '$1Lo definido')
    .replace(new RegExp(`\\s*${REF}`, 'g'), '')
    .replace(/,?\s*(?:del|el|en el|según el)\s+documento base\b/gi, '')
    .replace(/documento base/gi, 'caso')
    .replace(/ +([.,;:])/g, '$1');
}

function assemble(kind, body, approved, openIssues = []) {
  // Los títulos del prompt llevan instrucciones entre paréntesis para la IA; en el entregable sobran
  let text = stripSourceRefs(body.trim().replace(/^(#{2,3} \d+[a-z]?\.[^(\n]*?)\s*\([^\n]*\)\s*$/gm, '$1'));
  // Las instrucciones van justo después del título (o al inicio si la IA no puso título)
  const firstLine = text.split('\n')[0];
  text = /^#\s/.test(firstLine)
    ? `${firstLine}\n\n${implementerNotes(kind, approved)}\n${text.slice(firstLine.length)}`
    : `${implementerNotes(kind, approved)}\n\n${text}`;
  return `${text}\n\n---\n\n${stripSourceRefs(appendix(kind, approved, openIssues))}\n`;
}

module.exports = { TITLES, buildDocumentMessages, assemble, endpointsTable, implementerNotes, stripSourceRefs };
