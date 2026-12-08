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
const { sqlSchema } = require('./diagrams');
const { briefBlock } = require('./engine');
const { SCENARIOS } = require('./architectureScenarios');
const { STAGES } = require('./stages');
const { assumptionsMarkdown } = require('./assumptions');
const { buildTestPlan, testPlanMarkdown, EVIDENCE_RULE } = require('./testPlan');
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
    `> 5. ${kind === 'SPECIFICATION' ? `El Anexo F (**pruebas**) y el Anexo H (**criterios de aceptación**) definen cuándo está terminado: cada caso **dentro del MVP** debe quedar cubierto por una prueba automatizada (lo marcado como diferido o fuera de esta entrega no se implementa ni se prueba). ${EVIDENCE_RULE}` : 'La especificación del producto (documento hermano) define el qué; este documento define el cómo.'}`,
    '> 6. **Precedencia:** los anexos contienen el texto aprobado literal y mandan. El cuerpo explica y cita códigos; si alguna vez difiere de un anexo, vale el anexo.',
    '> 7. Si algo no está especificado, elige la opción más simple que sea coherente con estas decisiones y déjala anotada en el README.',
    `> 8. El anexo de **Decisiones complementarias** (${kind === 'SPECIFICATION' ? 'Anexo I' : 'en la Especificación, Anexo I'}) cierra vacíos que detectó la revisión final: **implementa cada corrección tal como está escrita**; donde corrija algo anterior, manda la corrección.`,
    ...(baseUrl ? [`> 9. Todas las rutas de la API cuelgan de \`${baseUrl}\` (sin otro prefijo ni versión adicional).`] : []),
  ].join('\n');
}

const TITLES = { SPECIFICATION: 'Especificación del producto', ARCHITECTURE: 'Arquitectura definitiva' };

/** Nombre del patrón en el entregable: sin etiquetas del catálogo ("escenario nuevo") ni proveedores que el equipo pudo cambiar. */
const patternName = (sc) => sc.docName || sc.name.replace(/\s*\(escenario nuevo\)/i, '');

/** Lo que el MVP deja fuera de esta entrega (funcionalidades WONT): sus casos de uso y criterios se nombran, no se detallan. */
function outOfScope(mvp, list) {
  const wont = new Set((mvp.features || []).filter((f) => f.priority === 'WONT').map((f) => f.id));
  const out = (x) => wont.has(x.featureId);
  return { inside: (list || []).filter((x) => !out(x)), outside: (list || []).filter(out) };
}
const outLine = (items) =>
  items.length
    ? `\n\n**Fuera de esta entrega** (no se implementan ni se prueban):\n${items.map((x) => `- **${x.code || '—'}** ${cell(String(x.name || x.criterion || '').replace(/^\s*fuera (?:del mvp|de esta entrega)[^:]*:\s*/i, ''))}`).join('\n')}`
    : '';

/**
 * Los pasos del recorrido se citan como R01, R02… (su posición en el Anexo
 * J.0). La IA del MVP a veces los nombra P01, P02…, que choca con otros
 * códigos del caso (por ejemplo, pacientes de prueba P01–P03). Se normalizan
 * antes de redactar y de armar los anexos, así cuerpo y anexos citan lo mismo.
 */
function withFlowCodes(approved = {}) {
  const flow = approved.MVP?.data?.mainFlow;
  if (!Array.isArray(flow) || !flow.length) return approved;
  const mainFlow = flow.map((s, i) => ({ ...s, id: `R${String(i + 1).padStart(2, '0')}` }));
  return { ...approved, MVP: { ...approved.MVP, data: { ...approved.MVP.data, mainFlow } } };
}

/**
 * Las observaciones de la revisión final citan secciones del caso del
 * cliente ("(secciones 6 y 15.1)", "(sección 8, Calcular reposición…)"),
 * útiles para el equipo pero rotas para quien solo recibe los documentos.
 */
function stripCaseSections(text) {
  return String(text || '')
    .replace(/\s*\((?:[^()]*?;\s*)?secci(?:ón|ones)\s+\d[^()]*\)/gi, '')
    .replace(/\s*\b(?:en|de|según)\s+(?:la\s+|las\s+)?secci(?:ón|ones)\s+\d+(?:\.\d+)*(?:\s*(?:,|y|o)\s*\d+(?:\.\d+)*)*/gi, '')
    .replace(/ +([,;:]|\.(?=\s|$))/g, '$1');
}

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
    const ex = camel.find((n) => /^[a-z]+(?:[A-Z][a-z0-9]+)+$/.test(n)) || camel[0];
    const col = ex.replace(/([a-z0-9])([A-Z]+)/g, (_, a, b) => `${a}_${b.toLowerCase()}`);
    return `Nombres en el JSON: **camelCase** (como \`${ex}\`); las columnas del Anexo A están en snake_case y se mapean 1:1 (\`${col}\` ↔ \`${ex}\`). \`204\` no lleva cuerpo.`;
  }
  return 'Nombres en el JSON: un campo que corresponde a una columna del Anexo A usa el mismo nombre (snake_case); los campos propios de la respuesta (identificadores con otro nombre, contadores, acciones permitidas) se definen en cada endpoint. `204` no lleva cuerpo.';
}

/**
 * Contrato común a todos los endpoints: lo que el equipo aprobó en "auth"
 * (esquema y reglas transversales: formato de error, paginación,
 * idempotencia…) va tal cual; solo se agregan valores por defecto para lo
 * que el equipo NO definió, así quien implemente no inventa un formato por ruta.
 */
/**
 * ¿El equipo ya fijó su formato de error en algún lugar de la API aprobada
 * (autenticación, supuestos o respuestas)? Si es así, el formato por defecto
 * no se agrega: dos formatos distintos son una contradicción en el entregable.
 */
const ERROR_FORMAT = /formato de error|cuerpo de error|\berror(?:es)?\s*[=:{(]|\b(?:un|el|todo|cada)\s+error\s+(?:devuelve|responde|tiene|usa|lleva)\b|\\?"c[oó]digo\\?"\s*:|\bc[oó]digo,\s*mensaje\b/i;
function definesErrorFormat(api) {
  return ERROR_FORMAT.test(JSON.stringify(api || {}));
}

function apiConventions(api) {
  const definesErrors = definesErrorFormat(api);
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

function navigationTable(fe) {
  const name = (id) => fe.screens.find((s) => s.id === id)?.name || id;
  return [
    '| Desde | Hacia | Cuándo |',
    '|---|---|---|',
    ...fe.navigation.map((n) => `| ${tag(n.from)}${cell(name(n.from))} | ${tag(n.to)}${cell(name(n.to))} | ${cell(n.trigger) || '—'} |`),
  ].join('\n');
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
  const { inside, outside } = outOfScope(mvp, mvp.useCases);
  return inside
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
    .join('\n\n') + outLine(outside);
}

function acceptanceAppendix(mvp) {
  const featName = (id) => mvp.features.find((f) => f.id === id)?.name || 'General';
  const { inside, outside } = outOfScope(mvp, mvp.acceptanceCriteria);
  return [
    '| Código | Funcionalidad | Qué se verifica | Resultado esperado |',
    '|---|---|---|---|',
    ...inside.map((c) => `| ${cell(c.code) || '—'} | ${cell(featName(c.featureId))} | ${cell(c.criterion)} | ${cell(c.expected)} |`),
  ].join('\n') + outLine(outside);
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
      : '_No se registraron en la etapa MVP; ver la sección «Requisitos no funcionales» del cuerpo._',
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
  if (!list.length) return '_La revisión final no dejó vacíos por cerrar._';
  const title = (k) => STAGES.find((s) => s.key === k)?.title || k;
  return list
    .map((i, n) => {
      const fixes = (i.fixes || []).map((f) => `   - **${title(f.stage)}:** ${stripCaseSections(f.change)}`).join('\n');
      return `${n + 1}. ${stripCaseSections(i.message)}${fixes ? `\n   - **Decisión a implementar:**\n${fixes.replace(/^ {3}- /gm, '     - ')}` : ''}`;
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
      '## Anexo B — Navegación entre pantallas',
      fe?.navigation?.length ? navigationTable(fe) : '_Sin navegación aprobada._',
      '## Anexo C — Endpoints',
      api ? `${apiConventions(api)}\n\n${endpointsTable(api)}\n\n${endpointDetails(api)}` : '_Sin API aprobada._',
      '## Anexo D — Pantallas',
      fe ? screensAppendix(fe) : '_Sin frontend aprobado._',
      '## Anexo E — Supuestos asumidos durante la definición',
      assumptionsMarkdown(approved, STAGES),
      '## Anexo F — Pruebas',
      testPlanMarkdown(buildTestPlan(approved), { compact: true, onDelete: db?.entities?.flatMap((e) => e.attributes.filter((a) => a.references).map((a) => a.onDelete || 'RESTRICT')) }),
      '## Anexo G — Casos de uso',
      mvp?.useCases?.length ? useCasesAppendix(mvp) : '_Sin casos de uso aprobados._',
      '## Anexo H — Criterios de aceptación',
      mvp?.acceptanceCriteria?.length ? acceptanceAppendix(mvp) : '_Sin criterios de aceptación aprobados._',
      '## Anexo I — Decisiones complementarias de la revisión final',
      openIssuesAppendix(openIssues),
      '## Anexo J — Funcionalidades, requisitos, reglas de negocio e integraciones (texto aprobado)',
      mvp ? requirementsAppendix(mvp) : '_Sin MVP aprobado._',
    ].join('\n\n');
  }

  const sc = SCENARIOS.find((s) => s.id === arch?.selectedId);
  const extra = (openIssues || []).some((i) => i?.fixes?.length) ? ', más lo que agreguen las decisiones complementarias del Anexo I' : '';
  return [
    '## Anexo K — Arquitectura elegida',
    sc
      ? `Patrón de partida elegido: **${patternName(sc)}**. Es el patrón general; las tecnologías y proveedores concretos (incluido dónde corre cada servicio externo) son los de las secciones 3 a 5 y los anexos de este documento, y mandan sobre el nombre del patrón${api ? `. La API vive bajo \`${api.baseUrl}\`` : ''}.`
      : '_Sin escenario seleccionado._',
    '## Anexo L — Variables de entorno',
    arch?.operations.envVars.length
      ? `| Variable | Descripción |\n|---|---|\n${arch.operations.envVars.map((v) => `| \`${v.name}\` | ${v.description} |`).join('\n')}`
      : '_No definidas._',
    '## Anexo M — Autenticación y operación (texto aprobado)',
    arch ? operationsAppendix(arch) : '_Sin arquitectura aprobada._',
    '## Anexo N — Capacidades del sistema',
    arch ? capabilitiesAppendix(arch) : '_Sin arquitectura aprobada._',
    '## Anexo O — Contratos que viven en la Especificación del producto',
    [
      'Para que exista **una sola fuente de verdad**, estos contratos no se repiten aquí; están en la Especificación del producto, que se entrega junto con este documento:',
      `- **Esquema SQL completo** (tablas, columnas, claves, índices, ON DELETE): Anexo A${db ? ` — ${db.entities.length} tablas: ${db.entities.map((e) => `\`${e.name}\``).join(', ')}${extra}.` : '.'}`,
      `- **Endpoints** (ruta, roles, parámetros, validaciones y códigos de respuesta): Anexo C${api ? ` — ${api.endpoints.length} endpoints bajo \`${api.baseUrl}\`${extra}.` : '.'}`,
      '- **Supuestos** asumidos durante la definición: Anexo E.',
      '- **Decisiones complementarias** de la revisión final (vinculantes): Anexo I.',
    ].join('\n'),
  ].join('\n\n');
}

/**
 * Códigos que las decisiones aprobadas citan pero que ningún anexo define
 * (datos y escenarios de prueba que vienen del caso: MED01, EX02, E06…).
 * Solo el cuerpo puede definirlos, así que se le piden uno por uno: si la IA
 * los omite, el entregable queda con referencias rotas.
 */
function codesToDefine(approved) {
  const text = JSON.stringify(Object.fromEntries(Object.entries(approved).map(([k, v]) => [k, v?.data])));
  const defined = new Set([...text.matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]));
  const family = (c) => c.match(/^[A-Z]+/)[0];
  const definedFamilies = new Set([...defined].filter((c) => /^[A-Z]+-?\d/.test(c)).map(family));
  const cited = new Set([...text.matchAll(/\b([A-Z]{1,4}\d{2,3})\b/g)].map((m) => m[1]));
  // S01…: supuestos (Anexo E los numera); el resto de familias con ids aprobados ya tiene su anexo
  return [...cited].filter((c) => !defined.has(c) && !definedFamilies.has(family(c)) && family(c) !== 'S').sort();
}

/** Secciones del cuerpo que redacta la IA: solo lo que los anexos NO dicen (el detalle vive en los anexos). */
function bodyStructure(kind, project, approved) {
  const sections =
    kind === 'SPECIFICATION'
      ? [
          'Resumen (qué es, para quién y qué entrega el MVP, en un párrafo)',
          'Problema, contexto y necesidad',
          'Usuarios objetivo (características y expectativas)',
          'Resultados esperados y métricas de éxito',
          'Alcance del MVP (qué entra, con prioridad; lo fuera del MVP y lo diferido en una sola línea con sus códigos)',
          'Recorrido principal (narrativa breve; los pasos literales están en el Anexo J.0)',
          ...(hasNonFunctional(approved) ? [] : ['Requisitos no funcionales (transcribe los del documento base con su código y métrica)']),
          'Datos de prueba (conjunto ficticio COMPLETO con sus identificadores; si el documento base trae uno, transcríbelo)',
          'Estrategia de pruebas (frameworks según la arquitectura y cómo se organizan; los casos están en el Anexo F)',
        ]
      : [
          'Resumen de la arquitectura elegida y por qué (un párrafo; sin tablas de puntaje de las descartadas)',
          'Componentes y comunicación (incluye diagrama `mermaid` flowchart)',
          'Base de datos (motor, versión, extensiones, migraciones; el esquema está en la Especificación, Anexo A)',
          'Backend (lenguaje, framework, versiones y estructura de módulos)',
          'Frontend (web y móvil si aplica: framework, versiones, cómo consume la API)',
          'Concurrencia, versiones e idempotencia',
          'Protección de datos y seguridad',
          'Pruebas automatizadas y CI (frameworks, cómo se corren, qué corre en cada push)',
          'Riesgos técnicos',
          'Pasos para levantar el proyecto desde cero (comandos exactos, uno por línea, en un bloque de código)',
        ];
  return [`# ${project.name} — ${TITLES[kind]}`, ...sections.map((t, i) => `## ${i + 1}. ${t}`)].join('\n');
}

function hasNonFunctional(approved) {
  return Boolean(approved.MVP?.data?.requirements?.nonFunctional?.length);
}

/** Mapa fijo de dónde está cada tema: reemplaza las secciones del cuerpo que solo remitían a un anexo. */
function annexMap(kind, approved) {
  const rows =
    kind === 'SPECIFICATION'
      ? [
          ['Casos de uso', 'Anexo G'],
          ['Funcionalidades (dentro y fuera del MVP)', 'Anexo J.1'],
          ['Requisitos funcionales y reglas de negocio', 'Anexos J.2 y J.3'],
          ['Integraciones', 'Anexo J.4'],
          ['Requisitos no funcionales', hasNonFunctional(approved) ? 'Anexo J.5' : 'Sección «Requisitos no funcionales»'],
          ['Modelo de datos (SQL)', 'Anexo A'],
          ['Endpoints y contrato común', 'Anexo C'],
          ['Pantallas y navegación', 'Anexos D y B'],
          ['Casos borde y pruebas', 'Anexo F'],
          ['Criterios de aceptación', 'Anexo H'],
          ['Supuestos', 'Anexo E'],
          ['Decisiones de la revisión final', 'Anexo I'],
          ['Tecnologías, autenticación, despliegue y operación', 'Arquitectura definitiva'],
        ]
      : [
          ['Patrón elegido', 'Anexo K'],
          ['Variables de entorno', 'Anexo L'],
          ['Identidad, sesión, permisos, Docker, despliegue, ambientes y observabilidad', 'Anexo M'],
          ['Archivos, tareas de fondo, avisos, IA y documentos', 'Anexo N'],
          ['Esquema SQL, endpoints, pantallas, reglas y criterios', 'Especificación del producto (Anexo O)'],
        ];
  return ['## Dónde está cada cosa', '', '| Tema | Dónde |', '|---|---|', ...rows.map(([a, b]) => `| ${a} | ${b} |`)].join('\n');
}

function buildDocumentMessages(kind, project, approvedRaw) {
  const approved = withFlowCodes(approvedRaw);
  const data = Object.entries(approved)
    .map(([k, v]) => `### ${k}\n${JSON.stringify(v.data)}`)
    .join('\n\n');
  const sc = SCENARIOS.find((s) => s.id === approved.ARCHITECTURE?.data.selectedId);
  const api = approved.API?.data;
  const toDefine = codesToDefine(approved);

  const structure = bodyStructure(kind, project, approved);

  return [
    {
      role: 'system',
      content: `Eres un arquitecto de software que redacta documentación técnica en español. Escribe un documento Markdown AUTOCONTENIDO: quien lo lea (incluida una IA sin acceso a conversaciones previas) debe poder implementar el producto solo con este documento. Usa exclusivamente las decisiones aprobadas que se entregan; no inventes funcionalidades (la única excepción son los datos de prueba, que puedes tomar del documento base del cliente si existe). Si una sección no tiene decisiones aprobadas que la respalden, dilo en una línea ("No definido en las etapas aprobadas") en vez de rellenarla. Sé concreto (nombres de tablas, rutas, roles reales). Prefiere precisión a extensión: cada sección debe contener decisiones verificables, no relleno. Cita un supuesto (S01, ARQ-S03…) solo si SU texto contiene esa misma decisión; si la decisión viene de otro campo aprobado, no se la atribuyas a un supuesto.
REGLAS DEL ENTREGABLE (la IA que implementa SOLO recibe estos dos documentos):
- No cites secciones del documento base ("§", "§§8.2", "documento base") ni menciones etapas, conversaciones o la herramienta con que se definió: escribe directamente el contenido de la decisión.
- Usa exactamente los nombres de tablas, columnas, rutas, roles y códigos (RN, API, CU, CA...) de los datos aprobados; no inventes abreviaturas ni alias de rutas.${api ? `\n- La API vive bajo \`${api.baseUrl}\`: no propongas otro prefijo ni versión (nada de "/v1" si no está aprobado).` : ''}
- Todo código que cites (RNF, datos de prueba, usuarios de prueba…) debe quedar DEFINIDO dentro de este documento: si no está en los datos aprobados, transcribe su contenido desde el documento base en la sección que corresponda; nunca dejes un código sin definir.${kind === 'SPECIFICATION' && toDefine.length ? `\n- Los anexos citan estos códigos y ninguno los define: defínelos TODOS en «Datos de prueba» (cada uno con su identificador y su contenido, tomados del documento base), aunque tengas que acortar otras secciones: ${toDefine.join(', ')}.` : ''}
- UNA SOLA VERSIÓN DE CADA DECISIÓN: los anexos (que agrega el sistema) traen el texto aprobado literal de reglas, requisitos, endpoints, pantallas, SQL, supuestos y capacidades. En el cuerpo NO los copies ni los parafrasees: explica cómo encajan, por qué, y cita el código (RN19, API33, UI04). Una regla escrita dos veces termina diciendo dos cosas distintas.
- Sé breve: el cuerpo completo debe caber en unos ${kind === 'SPECIFICATION' ? '8.000' : '6.000'} caracteres. Lo que sobra es ruido para quien implementa. Si una sección queda cubierta por un anexo, escribe solo lo que el anexo NO dice (cómo encaja, qué conflicto resuelve, qué orden seguir) en 2 a 5 líneas y remite; nunca la resumas.${kind === 'ARCHITECTURE' ? '\n- NO repitas la Especificación del producto (problema, usuarios, reglas, endpoints, pantallas, casos borde, datos de prueba, criterios): cita sus códigos. Cada dato fijo (versiones, plazos, matrices) se escribe UNA sola vez en este documento, en la sección que le corresponde; en las demás se cita.\n- NO repitas tus propios anexos: identidad, sesión, permisos, Docker, despliegue, ambientes y observabilidad están en el Anexo M; archivos, tareas de fondo, avisos, IA y documentos, en el Anexo N; las variables, en el Anexo L. El cuerpo no tiene secciones para esos temas: nómbralos solo donde otra sección los necesite, citando el anexo, sin volver a enunciar la decisión, sus plazos ni sus cifras.' : '\n- El cuerpo NO tiene secciones para casos de uso, reglas, integraciones, casos borde, modelo de datos, API, pantallas ni criterios de aceptación: viven en los anexos, y el sistema agrega al final un mapa de dónde está cada cosa. No los resumas en otras secciones.\n- En el alcance, lo que queda fuera del MVP o diferido va en UNA línea con sus códigos y nombres; su descripción ya está en el Anexo J.1.'}
- Los pasos del recorrido principal se citan como R01, R02… (Anexo J.0).
- Si dos datos aprobados no calzan, quédate con el más específico y dilo en una línea en "Riesgos técnicos"; no dejes las dos versiones.${sc ? `\nArquitectura seleccionada: ${patternName(sc)}. Es solo el patrón general: las tecnologías, proveedores y despliegue concretos salen de las decisiones aprobadas (ARCHITECTURE: auth, operations, capabilities, compatibility, assumptions); no agregues tecnologías que no estén aprobadas.` : ''}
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
    .replace(INTERNAL_FIELD, (m, group, key) => INTERNAL_LABELS[`${group}.${key}`] || INTERNAL_LABELS[group] || m)
    // Solo el espacio que dejó una cita quitada ("texto ." → "texto."); nunca toca ".env" ni rutas
    .replace(/ +([,;:]|\.(?=\s|$))/gm, '$1');
}

/** Nombres de campos internos de las etapas que a veces se filtran al texto aprobado. */
const INTERNAL_FIELD = /\b(operations|capabilities|auth|requirements)\.([A-Za-z]+)\b/g;
const INTERNAL_LABELS = {
  'operations.deployment': 'el procedimiento de despliegue (Arquitectura, Anexo M)',
  'operations.docker': 'la configuración Docker (Arquitectura, Anexo M)',
  'operations.envVars': 'las variables de entorno (Arquitectura, Anexo L)',
  'operations.environments': 'los ambientes (Arquitectura, Anexo M)',
  'operations.observability': 'la observabilidad (Arquitectura, Anexo M)',
  auth: 'la autenticación (Arquitectura, Anexo M)',
  capabilities: 'las capacidades del sistema (Arquitectura, Anexo N)',
  requirements: 'los requisitos (Especificación, Anexo J)',
};

function assemble(kind, body, approvedRaw, openIssues = []) {
  const approved = withFlowCodes(approvedRaw);
  // Los títulos del prompt llevan instrucciones entre paréntesis para la IA; en el entregable sobran
  let text = stripSourceRefs(body.trim().replace(/^(#{2,3} \d+[a-z]?\.[^(\n]*?)\s*\([^\n]*\)\s*$/gm, '$1'));
  // Las instrucciones van justo después del título (o al inicio si la IA no puso título)
  const firstLine = text.split('\n')[0];
  text = /^#\s/.test(firstLine)
    ? `${firstLine}\n\n${implementerNotes(kind, approved)}\n${text.slice(firstLine.length)}`
    : `${implementerNotes(kind, approved)}\n\n${text}`;
  return `${text}\n\n${annexMap(kind, approved)}\n\n---\n\n${stripSourceRefs(appendix(kind, approved, openIssues))}\n`;
}

module.exports = { TITLES, buildDocumentMessages, assemble, endpointsTable, implementerNotes, stripSourceRefs, stripCaseSections, withFlowCodes };
