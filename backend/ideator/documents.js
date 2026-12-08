/**
 * Documentos Markdown finales (EPIC 8, Sprint 10):
 *  - SPECIFICATION: especificación del producto.
 *  - ARCHITECTURE: arquitectura definitiva.
 *
 * Cada documento tiene dos partes:
 *  1. CUERPO redactado por la IA: explica el producto (o la arquitectura),
 *     cómo funciona, con diagramas y ejemplos, y cita códigos.
 *  2. ANEXOS DETERMINÍSTICOS armados por el sistema con el texto aprobado
 *     literal (reglas, casos de uso, SQL, endpoints, pantallas, decisiones de
 *     arquitectura), más vistas derivadas que ayudan a leerlos: leyenda de
 *     códigos, índice, resumen del modelo, matriz de permisos y matriz de
 *     trazabilidad. Lo derivado se calcula de los datos, así que no puede
 *     contradecirlos.
 *
 * Objetivo: que una IA o un desarrollador SIN contexto entienda el producto
 * leyendo de arriba abajo y pueda implementarlo solo con estos dos archivos.
 */
const { sqlSchema } = require('./diagrams');
const { briefBlock } = require('./engine');
const { SCENARIOS } = require('./architectureScenarios');
const { STAGES } = require('./stages');
const { assumptionsMarkdown } = require('./assumptions');
const { buildTestPlan, testPlanMarkdown, EVIDENCE_RULE } = require('./testPlan');
const { code } = require('./util');

const tag = (id) => (code(id) ? `${code(id)} · ` : '');
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n+\s*/g, ' ').trim();
const TITLES = { SPECIFICATION: 'Especificación del producto', ARCHITECTURE: 'Arquitectura definitiva' };

// ─── Anexos ──────────────────────────────────────────────────────────────────
// Orden de lectura: primero QUÉ hace el producto (reglas, casos, bordes,
// aceptación), luego CÓMO está construido (datos, API, pantallas) y al final
// pruebas, supuestos y decisiones de la revisión.
const ANNEX = {
  requirements: 'A', // funcionalidades, recorrido, RF, RN, integraciones, RNF
  useCases: 'B',
  edgeCases: 'C',
  acceptance: 'D',
  trace: 'E',
  data: 'F',
  api: 'G',
  ui: 'H',
  tests: 'I',
  assumptions: 'J',
  review: 'K',
  // Arquitectura (letras propias para que nunca choquen con las de la especificación)
  alternatives: 'L',
  identity: 'M',
  capabilities: 'N',
  operations: 'O',
  env: 'P',
  contracts: 'Q',
};

/**
 * Versiones anteriores de los documentos usaban otras letras, y el equipo a
 * veces las citó dentro del texto aprobado ("el Anexo A aprobado incorpora
 * BD37"). Se traducen a las letras actuales antes de redactar y de armar los
 * anexos, para que ninguna referencia quede apuntando a otro anexo.
 */
const LEGACY_ANNEX = {
  A: ANNEX.data, B: ANNEX.ui, C: ANNEX.api, D: ANNEX.ui, E: ANNEX.assumptions, F: ANNEX.tests, G: ANNEX.useCases,
  H: ANNEX.acceptance, I: ANNEX.review, J: ANNEX.requirements, K: ANNEX.alternatives, L: ANNEX.env, M: ANNEX.identity,
  N: ANNEX.capabilities, O: ANNEX.contracts,
};
function remapLegacyText(s) {
  return s
    .replace(/\bAnexos ([A-O])((?:\.\d+)?) y ([A-O])((?:\.\d+)?)\b/g, (m, a, x, b, y) => `Anexos ${legacyRef(a, x)} y ${legacyRef(b, y)}`)
    .replace(/\bAnexo ([A-O])((?:\.\d+)?)\b/g, (m, a, x) => `Anexo ${legacyRef(a, x)}`);
}
function legacyRef(letter, sub) {
  if (letter === 'F' && sub === '.2') return ANNEX.edgeCases; // casos borde: ahora anexo propio
  if (letter === 'J') return `${ANNEX.requirements}${sub}`; // J.0–J.5 → A.0–A.5
  if (letter === 'D' || letter === 'B') return ANNEX.ui;
  return LEGACY_ANNEX[letter] || letter;
}
function deepMap(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => deepMap(x, fn));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepMap(x, fn)]));
  return v;
}

/**
 * Los pasos del recorrido se citan como R01, R02… (su posición en el Anexo
 * A.0). La IA del MVP a veces los nombra P01, P02…, que choca con otros
 * códigos del caso (por ejemplo, pacientes de prueba P01–P03).
 */
function withFlowCodes(approved = {}) {
  const flow = approved.MVP?.data?.mainFlow;
  if (!Array.isArray(flow) || !flow.length) return approved;
  const mainFlow = flow.map((s, i) => ({ ...s, id: `R${String(i + 1).padStart(2, '0')}` }));
  return { ...approved, MVP: { ...approved.MVP, data: { ...approved.MVP.data, mainFlow } } };
}

/** Datos aprobados listos para el entregable: códigos del recorrido y referencias a anexos al día. No muta la entrada. */
function prepare(approvedRaw = {}) {
  const withFlow = withFlowCodes(approvedRaw);
  return Object.fromEntries(Object.entries(withFlow).map(([k, v]) => [k, v && v.data ? { ...v, data: deepMap(v.data, remapLegacyText) } : v]));
}

// ─── Encabezado ──────────────────────────────────────────────────────────────

const hasReviewDecisions = (openIssues) => (openIssues || []).some((i) => i && i.message);

/** Cómo debe usar este documento quien no participó en la definición. */
function implementerNotes(kind, approved = {}, openIssues = []) {
  const baseUrl = approved.API?.data?.baseUrl;
  const spec = kind === 'SPECIFICATION';
  const notes = [
    `Este documento y su hermano (**${spec ? TITLES.ARCHITECTURE : TITLES.SPECIFICATION}**) se entregan juntos y son la única fuente: no existe otra conversación ni otro documento. Todas las decisiones ya fueron aprobadas por el equipo.`,
    spec
      ? 'La primera parte (secciones numeradas) explica el producto y cómo funciona; los **anexos** contienen el texto normativo completo (reglas, casos, datos, API, pantallas). Cada regla está escrita **una sola vez**, en su anexo; el cuerpo la explica y la cita por su código.'
      : 'La primera parte (secciones numeradas) explica la arquitectura y cómo encajan las piezas; los **anexos** contienen las decisiones aprobadas completas. La Especificación del producto define el qué; este documento, el cómo.',
    'Se implementa **solo** lo clasificado como parte de esta entrega (MVP). Lo marcado como diferido, simulado o fuera del MVP no se construye ni se prueba.',
    'Los nombres de tablas, columnas, rutas, códigos de estado y roles son el contrato entre frontend, backend y base de datos: se usan **exactamente** como están escritos.',
    `Los **supuestos** (${spec ? '' : 'Especificación, '}Anexo ${ANNEX.assumptions}) son decisiones vigentes tomadas con información incompleta y confirmadas por el equipo.`,
    spec
      ? `El producto está terminado cuando cada criterio de aceptación (Anexo ${ANNEX.acceptance}) y cada caso borde (Anexo ${ANNEX.edgeCases}) dentro del MVP queda cubierto por pruebas (Anexo ${ANNEX.tests}). ${EVIDENCE_RULE}`
      : `Las tecnologías, versiones y procedimientos de los Anexos ${ANNEX.identity}, ${ANNEX.capabilities} y ${ANNEX.operations} son obligatorios; no se sustituyen por equivalentes.`,
    'Si un detalle menor no está especificado, se elige la opción más simple coherente con estas decisiones y se anota en el README.',
    ...(hasReviewDecisions(openIssues) ? [`El Anexo ${ANNEX.review} (Especificación) agrega decisiones de la revisión final que completan los anexos; se implementan junto con ellos.`] : []),
    ...(baseUrl ? [`Todas las rutas de la API cuelgan de \`${baseUrl}\` (sin otro prefijo ni versión adicional).`] : []),
  ];
  return ['> **Cómo usar este documento (persona o IA que implementa):**', ...notes.map((n, i) => `> ${i + 1}. ${n}`)].join('\n');
}

/** Familias de códigos presentes y dónde se definen, para leer los anexos sin adivinar. */
function codeLegend(kind, approved) {
  const mvp = approved.MVP?.data || {};
  const r = mvp.requirements || {};
  const has = (list, re) => (list || []).some((x) => re.test(String(x.code || x.id || '')));
  const rows = [
    has(mvp.features, /^F\d/) && ['F01…', 'Funcionalidad (alcance del MVP)', `Anexo ${ANNEX.requirements}.1`],
    (mvp.mainFlow || []).length && ['R01…', 'Paso del recorrido principal', `Anexo ${ANNEX.requirements}.0`],
    has(r.functional, /^RF/) && ['RF01…', 'Requisito funcional', `Anexo ${ANNEX.requirements}.2`],
    has(r.businessRules, /^RN/) && ['RN01…', 'Regla de negocio (estados, límites, permisos)', `Anexo ${ANNEX.requirements}.3`],
    has(r.integrations, /^INT/) && ['INT01…', 'Integración con un servicio externo', `Anexo ${ANNEX.requirements}.4`],
    has(r.nonFunctional, /^RNF/) && ['RNF01…', 'Requisito no funcional con su métrica', `Anexo ${ANNEX.requirements}.5`],
    has(mvp.useCases, /^CU/) && ['CU01…', 'Caso de uso', `Anexo ${ANNEX.useCases}`],
    has(mvp.edgeCases, /^CB/) && ['CB01…', 'Caso borde', `Anexo ${ANNEX.edgeCases}`],
    has(mvp.acceptanceCriteria, /^CA/) && ['CA01…', 'Criterio de aceptación', `Anexo ${ANNEX.acceptance}`],
    has(approved.DATABASE?.data?.entities, /^BD\d/) && ['BD01…', 'Tabla de la base de datos', `Anexo ${ANNEX.data}`],
    has(approved.API?.data?.endpoints, /^API/) && ['API01…', 'Endpoint de la API', `Anexo ${ANNEX.api}`],
    has(approved.FRONTEND?.data?.screens, /^UI/) && ['UI01…', 'Pantalla', `Anexo ${ANNEX.ui}`],
    STAGES.some((s) => (approved[s.key]?.data?.assumptions || []).some((a) => code(a.id))) && ['S01, BD-S01, API-S01…', 'Supuesto confirmado', `Anexo ${ANNEX.assumptions}`],
  ].filter(Boolean);
  if (!rows.length) return '';
  const where = (w) => (kind === 'SPECIFICATION' ? w : `Especificación, ${w}`);
  return [
    '**Leyenda de códigos** (cada código se define una sola vez, en el lugar indicado):',
    '',
    '| Código | Qué identifica | Dónde se define |',
    '|---|---|---|',
    ...rows.map(([c, w, d]) => `| ${c} | ${w} | ${where(d)} |`),
    ...(kind === 'SPECIFICATION' ? ['| Otros (usuarios, pacientes, documentos, escenarios de prueba) | Datos de prueba ficticios | Sección «Datos de prueba» |'] : []),
  ].join('\n');
}

/** Ancla de un título al estilo GitHub (minúsculas, sin puntuación, espacios → guiones). */
function anchor(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Índice con enlaces a cada sección de nivel 2. */
function tableOfContents(md) {
  const heads = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim()).filter((h) => h !== 'Índice');
  if (heads.length < 3) return '';
  return ['## Índice', '', ...heads.map((h) => `- [${h}](#${anchor(h)})`)].join('\n');
}

// ─── Utilidades de anexos ────────────────────────────────────────────────────

/** Lo que el MVP deja fuera de esta entrega (WONT): sus casos de uso y criterios se nombran, no se detallan. */
function outOfScope(mvp, list) {
  const wont = new Set((mvp.features || []).filter((f) => f.priority === 'WONT').map((f) => f.id));
  const out = (x) => wont.has(x.featureId);
  return { inside: (list || []).filter((x) => !out(x)), outside: (list || []).filter(out) };
}
const outLine = (items) =>
  items.length
    ? `\n\n**Fuera de esta entrega** (no se implementan ni se prueban):\n${items.map((x) => `- **${x.code || '—'}** ${cell(String(x.name || x.criterion || '').replace(/^\s*fuera (?:del mvp|de esta entrega)[^:]*:\s*/i, ''))}`).join('\n')}`
    : '';

/** Texto largo de una decisión → párrafo, o una viñeta por oración si es muy largo (se lee mejor que una celda). */
function prose(text) {
  const t = String(text || '').trim();
  if (!t) return '_Sin definir._';
  if (t.length < 450) return t;
  const parts = t.split(/(?<=\.)\s+(?=[A-ZÁÉÍÓÚÑ¿¡`])/u).map((x) => x.trim()).filter(Boolean);
  return parts.length > 2 ? parts.map((p) => `- ${p}`).join('\n') : t;
}

/**
 * Las observaciones de la revisión final citan secciones del caso del
 * cliente ("(secciones 6 y 15.1)"), rotas para quien solo recibe los documentos.
 */
function stripCaseSections(text) {
  return String(text || '')
    .replace(/\s*\((?:[^()]*?;\s*)?secci(?:ón|ones)\s+\d[^()]*\)/gi, '')
    .replace(/\s*\b(?:en|de|según)\s+(?:la\s+|las\s+)?secci(?:ón|ones)\s+\d+(?:\.\d+)*(?:\s*(?:,|y|o)\s*\d+(?:\.\d+)*)*/gi, '')
    .replace(/ +([,;:]|\.(?=\s|$))/g, '$1');
}

// ─── Anexo A: funcionalidades, requisitos y reglas ───────────────────────────

function requirementsAppendix(mvp) {
  const r = mvp.requirements || {};
  const L = ANNEX.requirements;
  const PRIO = { MUST: 'Imprescindible (MVP)', SHOULD: 'Importante (MVP)', COULD: 'Deseable (diferida)', WONT: 'Fuera del MVP' };
  const list = (items, fmt) => (items?.length ? items.map(fmt).join('\n') : '_Ninguno._');
  return [
    `### ${L}.0 Recorrido principal`,
    (mvp.mainFlow || []).length ? mvp.mainFlow.map((p, i) => `${i + 1}. ${code(p.id) ? `**${code(p.id)}** ` : ''}${p.actor ? `${cell(p.actor)}: ` : ''}${cell(p.action)}`).join('\n') : '_Sin recorrido aprobado._',
    `### ${L}.1 Funcionalidades`,
    ['| ID | Funcionalidad | Prioridad | Descripción |', '|---|---|---|---|', ...(mvp.features || []).map((f) => `| ${f.id} | ${cell(f.name)} | ${PRIO[f.priority] || cell(f.priority)} | ${cell(f.description)} |`)].join('\n'),
    `### ${L}.2 Requisitos funcionales`,
    list(r.functional, (x) => `- **${x.id}** ${cell(x.description)}`),
    `### ${L}.3 Reglas de negocio`,
    list(r.businessRules, (x) => `- **${x.id}** ${cell(x.description)}`),
    `### ${L}.4 Integraciones`,
    list(r.integrations, (x) => `- **${x.id}${x.name ? ` · ${cell(x.name)}` : ''}** ${cell(x.purpose || x.description)}`),
    `### ${L}.5 Requisitos no funcionales`,
    r.nonFunctional?.length
      ? ['| ID | Categoría | Requisito | Métrica / umbral |', '|---|---|---|---|', ...r.nonFunctional.map((x) => `| ${x.id} | ${cell(x.category) || '—'} | ${cell(x.description)} | ${cell(x.metric) || '—'} |`)].join('\n')
      : '_No se registraron en el MVP; ver la sección «Requisitos no funcionales» del cuerpo._',
  ].join('\n\n');
}

// ─── Anexos B–D: casos de uso, casos borde y criterios ──────────────────────

function useCasesAppendix(mvp) {
  const featName = (id) => mvp.features.find((f) => f.id === id)?.name;
  const { inside, outside } = outOfScope(mvp, mvp.useCases);
  return (
    inside
      .map((u) =>
        [
          `#### ${u.code ? `${u.code} — ` : ''}${u.name}`,
          `- **Actor:** ${u.actor || '—'}${featName(u.featureId) ? ` · **Funcionalidad:** ${u.featureId} ${featName(u.featureId)}` : ''}`,
          `- **Precondición:** ${u.preconditions || '—'}`,
          u.steps.length ? `- **Pasos:**\n${u.steps.map((s, i) => `  ${i + 1}. ${String(s).replace(/^\s*(?:paso\s*)?\d+[.)-]\s*/i, '')}`).join('\n')}` : '',
          `- **Resultado:** ${u.result || '—'}`,
        ]
          .filter(Boolean)
          .join('\n')
      )
      .join('\n\n') + outLine(outside)
  );
}

const EDGE_LABEL = {
  MISSING_DATA: 'Falta información',
  INVALID_DATA: 'Dato inválido',
  ACTION_NOT_POSSIBLE: 'Acción no posible',
  INSUFFICIENT_PERMISSIONS: 'Permisos',
  MISSING_RESOURCE: 'Recurso inexistente',
  DEPENDENCY_DOWN: 'Servicio caído',
  OTHER: 'Otro',
};
const OUT_OF_SCOPE = /^\s*fuera (?:del mvp|de esta entrega)\b/i;

function edgeCasesAppendix(mvp) {
  const all = mvp.edgeCases || [];
  const inside = all.filter((e) => !OUT_OF_SCOPE.test(e.scenario));
  const outside = all.filter((e) => OUT_OF_SCOPE.test(e.scenario));
  if (!all.length) return '_Sin casos borde aprobados._';
  const counts = Object.entries(EDGE_LABEL)
    .map(([k, l]) => [l, inside.filter((e) => e.category === k).length])
    .filter(([, n]) => n);
  return [
    `Cada caso describe una situación concreta y la respuesta observable del sistema. Todos los casos dentro del MVP tienen una prueba funcional (Anexo ${ANNEX.tests}). Por tipo: ${counts.map(([l, n]) => `${l} (${n})`).join(', ')}.`,
    ['| Código | Tipo | Situación | Comportamiento esperado |', '|---|---|---|---|', ...inside.map((e) => `| ${code(e.id) || '—'} | ${EDGE_LABEL[e.category] || 'Otro'} | ${cell(e.scenario)} | ${cell(e.expectedBehavior) || '—'} |`)].join('\n'),
    ...(outside.length ? [`**Fuera de esta entrega** (no se implementan ni se prueban):\n${outside.map((e) => `- **${code(e.id) || '—'}** ${cell(e.scenario.replace(OUT_OF_SCOPE, '').replace(/^[^:]*:\s*/, ''))}`).join('\n')}`] : []),
  ].join('\n\n');
}

function acceptanceAppendix(mvp) {
  const featName = (id) => mvp.features.find((f) => f.id === id)?.name || 'General';
  const { inside, outside } = outOfScope(mvp, mvp.acceptanceCriteria);
  return (
    ['| Código | Funcionalidad | Qué se verifica | Resultado esperado |', '|---|---|---|---|', ...inside.map((c) => `| ${cell(c.code) || '—'} | ${cell(featName(c.featureId))} | ${cell(c.criterion)} | ${cell(c.expected)} |`)].join('\n') +
    outLine(outside)
  );
}

// ─── Anexo E: trazabilidad ───────────────────────────────────────────────────

const endpointLabel = (api, e) => code(e.id) || `${e.method} ${api.baseUrl}${e.path}`;
/** "GET /api/x/:id" (como lo escribe una pantalla) → endpoint aprobado. */
function findEndpoint(api, ref) {
  const m = String(ref).trim().match(/^([A-Z]+)\s+(\S+)/);
  if (!m) return api.endpoints.find((e) => code(e.id) && code(e.id) === String(ref).trim());
  const norm = (p) => p.replace(/\/+$/, '').replace(/:[^/]+/g, ':x');
  return api.endpoints.find((e) => e.method === m[1] && [norm(`${api.baseUrl}${e.path}`), norm(e.path)].includes(norm(m[2])));
}
const uniq = (list) => [...new Set(list.filter(Boolean))];
const codesIn = (text, prefix) => uniq([...String(text || '').matchAll(new RegExp(`\\b${prefix}(\\d{2,3})(?:\\s*(?:–|-|a)\\s*${prefix}?(\\d{2,3}))?\\b`, 'g'))].flatMap((m) => {
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  if (b < a || b - a > 40) return [`${prefix}${m[1]}`];
  return Array.from({ length: b - a + 1 }, (_, i) => `${prefix}${String(a + i).padStart(m[1].length, '0')}`);
}));
const joinCodes = (list) => (list.length ? list.join(', ') : '—');

function traceAppendix(approved) {
  const mvp = approved.MVP?.data;
  const api = approved.API?.data;
  const fe = approved.FRONTEND?.data;
  if (!mvp?.features?.length) return '_Sin funcionalidades aprobadas._';
  const screens = fe?.screens || [];
  const rows = mvp.features
    .filter((f) => f.priority !== 'WONT')
    .map((f) => {
      const rf = (mvp.requirements?.functional || []).filter((r) => r.featureId === f.id).map((r) => r.id);
      const cu = (mvp.useCases || []).filter((u) => u.featureId === f.id).map((u) => u.code || u.id);
      const ca = (mvp.acceptanceCriteria || []).filter((c) => c.featureId === f.id).map((c) => c.code || c.id);
      const scr = screens.filter((s) => (s.features || []).includes(f.id));
      const eps = api ? uniq(scr.flatMap((s) => s.endpoints.map((r) => findEndpoint(api, r)).filter(Boolean))) : [];
      const tables = uniq(eps.map((e) => e.entity).filter(Boolean)).map((t) => `\`${t}\``);
      return `| ${f.id} ${cell(f.name)} | ${joinCodes(rf)} | ${joinCodes(cu)} | ${joinCodes(ca)} | ${joinCodes(scr.map((s) => code(s.id) || s.name))} | ${joinCodes(eps.map((e) => endpointLabel(api, e)))} | ${joinCodes(tables)} |`;
    });
  // Si las pantallas no declaran funcionalidades, esas columnas quedarían vacías: se omiten en vez de mostrar guiones
  const linked = screens.some((s) => (s.features || []).length);
  const header = linked ? '| Funcionalidad | Requisitos | Casos de uso | Criterios | Pantallas | Endpoints | Tablas |' : '| Funcionalidad | Requisitos | Casos de uso | Criterios |';
  const body = linked ? rows : rows.map((r) => r.split(' | ').slice(0, 4).join(' | ') + ' |');
  const sub = (() => {
    let n = 0;
    return (t) => `### ${ANNEX.trace}.${++n} ${t}`;
  })();
  const out = [
    sub(linked ? 'Funcionalidad → requisitos, casos, pantallas, endpoints y tablas' : 'Funcionalidad → requisitos, casos y criterios'),
    linked
      ? 'Se calcula a partir de los vínculos aprobados (requisito, caso de uso y criterio → funcionalidad; pantalla → funcionalidades y endpoints; endpoint → tabla principal). Sirve para revisar el impacto de un cambio: si cambia una funcionalidad, se revisan todas las piezas de su fila.'
      : 'Se calcula a partir de los vínculos aprobados (requisito, caso de uso y criterio → funcionalidad). Las pantallas y endpoints de cada regla están en la tabla siguiente.',
    [header, `|${header.split('|').slice(1, -1).map(() => '---').join('|')}|`, ...body].join('\n'),
  ];

  // Dónde se aplica cada regla: endpoints, pantallas, tablas y casos que la citan
  const rules = (mvp.requirements?.businessRules || []).filter((r) => code(r.id));
  if (rules.length) {
    const cites = (text, id) => codesIn(text, id.match(/^[A-Z]+/)[0]).includes(id);
    const byRule = rules.map((r) => {
      const eps = (api?.endpoints || []).filter((e) => cites(JSON.stringify([e.summary, e.authorization, e.params, e.responses]), r.id));
      const scr = screens.filter((s) => cites(JSON.stringify(s), r.id));
      const tables = (approved.DATABASE?.data?.entities || []).filter((e) => cites(e.description, r.id));
      const ca = (mvp.acceptanceCriteria || []).filter((c) => cites(`${c.criterion} ${c.expected}`, r.id));
      const cb = (mvp.edgeCases || []).filter((c) => cites(`${c.scenario} ${c.expectedBehavior}`, r.id));
      return `| ${r.id} | ${joinCodes(eps.map((e) => endpointLabel(api, e)))} | ${joinCodes(scr.map((s) => code(s.id) || s.name))} | ${joinCodes(tables.map((t) => code(t.id) || `\`${t.name}\``))} | ${joinCodes([...ca.map((c) => c.code || c.id), ...cb.map((c) => code(c.id))].filter(Boolean))} |`;
    });
    out.push(
      sub('Regla de negocio → dónde se aplica'),
      'Lugares del diseño que citan expresamente cada regla. Una regla sin endpoint se aplica en los procesos automáticos o en la interfaz indicada.',
      ['| Regla | Endpoints | Pantallas | Tablas | Criterios y casos borde |', '|---|---|---|---|---|', ...byRule].join('\n')
    );
  }

  // Cobertura de endpoints por pantallas
  if (api?.endpoints?.length && screens.length) {
    const used = new Set(screens.flatMap((s) => s.endpoints.map((r) => findEndpoint(api, r)).filter(Boolean)));
    const unused = api.endpoints.filter((e) => !used.has(e));
    out.push(
      sub('Endpoints sin pantalla'),
      unused.length
        ? `Estos endpoints no los llama ninguna pantalla porque los usan procesos automáticos, la página pública o un flujo descrito en su contrato: ${unused.map((e) => endpointLabel(api, e)).join(', ')}.`
        : 'Todos los endpoints tienen al menos una pantalla que los usa.'
    );
  }
  return out.join('\n\n');
}

// ─── Anexo F: modelo de datos ────────────────────────────────────────────────

function dataAppendix(db) {
  const L = ANNEX.data;
  const refsOf = (e) => uniq(e.attributes.filter((a) => a.references).map((a) => a.references.entity));
  const usedBy = (e) => db.entities.filter((x) => x.attributes.some((a) => a.references?.entity === e.name)).map((x) => x.name);
  const keys = (e) => {
    const uniqueCols = e.attributes.filter((a) => a.unique && !a.primaryKey).map((a) => a.name);
    const uniqueIdx = (e.indexes || []).filter((i) => i.unique).map((i) => `(${i.columns.join(', ')})`);
    return [...uniqueCols, ...uniqueIdx];
  };
  const summary = [
    '| Código | Tabla | Columnas | Depende de (FK) | La referencian | Únicos |',
    '|---|---|---|---|---|---|',
    ...db.entities.map((e) => `| ${code(e.id) || '—'} | \`${e.name}\` | ${e.attributes.length} | ${joinCodes(refsOf(e).map((t) => `\`${t}\``))} | ${joinCodes(usedBy(e).map((t) => `\`${t}\``))} | ${cell(joinCodes(keys(e)))} |`),
  ].join('\n');
  const rels = (db.relations || []).length
    ? ['| Desde | Hacia | Cardinalidad | Significado |', '|---|---|---|---|', ...db.relations.map((r) => `| \`${r.from}\` | \`${r.to}\` | ${r.type} | ${cell(r.description) || '—'} |`)].join('\n')
    : '';
  return [
    `${db.entities.length} tablas en PostgreSQL. Primero un resumen para orientarse; el contrato completo (tipos, claves, índices, ON DELETE y reglas de cada tabla) es el SQL de ${L}.3.`,
    `### ${L}.1 Resumen de tablas`,
    summary,
    ...(rels ? [`### ${L}.2 Relaciones`, rels] : [`### ${L}.2 Relaciones`, 'Las relaciones son las claves foráneas del resumen y del SQL.']),
    `### ${L}.3 Esquema SQL (PostgreSQL)`,
    '```sql\n' + sqlSchema(db) + '\n```',
  ].join('\n\n');
}

// ─── Anexo G: API ────────────────────────────────────────────────────────────

/** Cómo se llaman los campos del JSON respecto de las columnas, según el estilo que el equipo ya aprobó. */
function namingRule(api) {
  const names = api.endpoints.flatMap((e) => ['body', 'query'].flatMap((w) => (e.params?.[w] || []).map((p) => p.name)));
  const camel = names.filter((n) => /[a-z][A-Z]/.test(n));
  const snake = names.filter((n) => /[a-z]_[a-z]/.test(n));
  if (camel.length > snake.length) {
    const ex = camel.find((n) => /^[a-z]+(?:[A-Z][a-z0-9]+)+$/.test(n)) || camel[0];
    const col = ex.replace(/([a-z0-9])([A-Z]+)/g, (_, a, b) => `${a}_${b.toLowerCase()}`);
    return `Nombres en el JSON: **camelCase** (como \`${ex}\`); las columnas del Anexo ${ANNEX.data} están en snake_case y se mapean 1:1 (\`${col}\` ↔ \`${ex}\`). \`204\` no lleva cuerpo.`;
  }
  return `Nombres en el JSON: un campo que corresponde a una columna del Anexo ${ANNEX.data} usa el mismo nombre (snake_case); los campos propios de la respuesta (identificadores con otro nombre, contadores, acciones permitidas) se definen en cada endpoint. \`204\` no lleva cuerpo.`;
}

/** ¿El equipo ya fijó su formato de error en algún lugar de la API aprobada? Dos formatos serían una contradicción. */
const ERROR_FORMAT = /formato de error|cuerpo de error|\berror(?:es)?\s*[=:{(]|\b(?:un|el|todo|cada)\s+error\s+(?:devuelve|responde|tiene|usa|lleva)\b|\\?"c[oó]digo\\?"\s*:|\bc[oó]digo,\s*mensaje\b/i;
function definesErrorFormat(api) {
  return ERROR_FORMAT.test(JSON.stringify(api || {}));
}

function apiConventions(api) {
  const definesErrors = definesErrorFormat(api);
  return [
    '**Contrato común a todos los endpoints** (aplica salvo que un endpoint diga otra cosa):',
    `- Todas las rutas cuelgan de \`${api.baseUrl}\`.`,
    api.auth?.scheme ? `- **Autenticación:** ${cell(api.auth.scheme)}` : '',
    api.auth?.description ? `- **Reglas transversales:**\n${prose(api.auth.description).replace(/^- /gm, '  - ').replace(/^(?! {2}- )(.+)$/gm, '  $1')}` : '',
    `- ${namingRule(api)}`,
    definesErrors ? '' : '- Error (4xx/5xx): `{ "error": "mensaje legible", "code": "IDENTIFICADOR_ESTABLE", "fields": { "campo": "motivo" } }`; `fields` solo en errores de validación (400/422).',
  ]
    .filter(Boolean)
    .join('\n');
}

function endpointsTable(api) {
  const rows = api.endpoints.map((e) => {
    const auth = e.requiresAuth ? 'Sí' : 'No';
    const codes = e.responses.map((r) => r.status).join(', ');
    return `| ${code(e.id) || '—'} | ${e.method} | \`${api.baseUrl}${e.path}\` | ${cell(e.summary)} | ${auth} | ${codes} |`;
  });
  return ['| ID | Método | Ruta | Operación | Sesión | Códigos |', '|---|---|---|---|---|---|', ...rows].join('\n');
}

/** Quién puede llamar cada endpoint, por rol (✓); la regla fina de cada uno está en su detalle. */
function authorizationMatrix(api) {
  const roles = uniq(api.endpoints.flatMap((e) => e.roles || []));
  if (!roles.length) return '';
  const rows = api.endpoints.map((e) => {
    const marks = roles.map((r) => (!e.requiresAuth ? 'público' : !e.roles.length ? 'sesión' : e.roles.includes(r) ? '✓' : '—'));
    return `| ${endpointLabel(api, e)} | ${e.method} \`${e.path}\` | ${marks.join(' | ')} |`;
  });
  return [
    `**Leyenda:** ✓ el rol puede llamarlo (sujeto a la regla de su detalle) · — no puede · «sesión»: cualquier cuenta autenticada · «público»: sin sesión. Ocultar un botón no reemplaza esta validación: el servidor la aplica en cada petición.`,
    [`| ID | Operación | ${roles.join(' | ')} |`, `|---|---|${roles.map(() => '---').join('|')}|`, ...rows].join('\n'),
  ].join('\n\n');
}

/** Valor ilustrativo según el tipo y el nombre del parámetro (nunca inventa reglas: solo forma). */
function sampleValue(p) {
  const t = String(p.type || '').toLowerCase().split('|')[0].trim();
  const name = String(p.name || '').toLowerCase();
  const hint = `${p.validation || ''} ${p.description || ''}`;
  if (t === 'uuid' || /(^|_)id$/.test(name)) {
    // Un UUID distinto por nombre, para no sugerir que la clave de idempotencia y el recurso son el mismo valor
    const n = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 0xfffffff, 7).toString(16).padStart(7, '0');
    return `${n}0-5d4a-4c3b-9a8e-1f2d3c4b5a60`;
  }
  if (t === 'integer' || t === 'int') return name.includes('version') ? 3 : 1;
  if (t === 'number' || t === 'decimal' || t === 'float') return 1;
  if (t === 'boolean' || t === 'bool') return true;
  if (t === 'date') return '2026-12-03';
  if (t === 'datetime' || t === 'timestamp') return '2026-12-03T09:00:00-03:00';
  if (t === 'object') return { '…': 'estructura según la descripción del parámetro' };
  if (t === 'array') return ['… elementos según la descripción del parámetro'];
  if (/correo|email/.test(name)) return 'usuario@ejemplo.cl';
  if (/clave|password|contrasena/.test(name)) return '••••••••••••';
  // Primer valor permitido que el contrato nombra ("Admite tomar, posponer…", "uno de `a`, `b`")
  const tick = hint.match(/`([a-z][a-z0-9_]*)`/);
  if (tick) return tick[1];
  const admite = hint.match(/\b(?:[Aa]dmite|[Uu]no de|[Vv]alores?:?)\s+([a-z][a-z0-9_]*)\b/);
  if (admite && !['solo', 'un', 'una', 'el', 'la', 'los', 'las', 'valores', 'hasta'].includes(admite[1])) return admite[1];
  return `<${p.name}>`;
}

/** Ejemplo mínimo de solicitud HTTP con los parámetros obligatorios del contrato. */
function requestExample(api, e) {
  const req = (list) => (list || []).filter((x) => x.required);
  let path = `${api.baseUrl}${e.path}`;
  (e.params.path || []).forEach((p) => {
    path = path.replace(new RegExp(`:${p.name}\\b`), String(sampleValue(p)));
  });
  const query = req(e.params.query).map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(String(sampleValue(p)))}`);
  const headers = req(e.params.headers).map((p) => `${p.name}: ${sampleValue(p)}`);
  const bodyParams = req(e.params.body);
  const binary = (e.params.body || []).some((p) => /binary|file|archivo/i.test(p.type));
  const body = bodyParams.length && !binary ? JSON.stringify(Object.fromEntries(bodyParams.map((p) => [p.name, sampleValue(p)])), null, 2) : '';
  if (!body && !query.length && !headers.length && !binary) return '';
  const lines = [`${e.method} ${path}${query.length ? `?${query.join('&')}` : ''}`, ...headers];
  if (binary) lines.push('Content-Type: multipart/form-data', '', `(partes del formulario: ${(e.params.body || []).map((p) => p.name).join(', ')})`);
  else if (body) lines.push('Content-Type: application/json', '', body);
  return `**Ejemplo mínimo de solicitud** (solo campos obligatorios; valores ilustrativos, las reglas son las de arriba):\n\n\`\`\`http\n${lines.join('\n')}\n\`\`\``;
}

function endpointDetails(api) {
  return api.endpoints
    .map((e) => {
      const p = (list, title) =>
        list.length
          ? `**${title}:**\n${list.map((x) => `- \`${x.name}\` (${x.type}${x.required ? ', obligatorio' : ''})${x.description ? ` — ${x.description}` : ''}${x.validation ? ` · Validación: ${x.validation}` : ''}`).join('\n')}`
          : '';
      const who = [e.requiresAuth ? 'requiere sesión' : 'sin sesión', e.roles.length ? `roles: ${e.roles.join(', ')}` : '', e.requiresMembership ? 'acceso vigente al perfil' : ''].filter(Boolean).join(' · ');
      return [
        `#### ${tag(e.id)}${e.method} ${api.baseUrl}${e.path}`,
        e.summary,
        `**Acceso:** ${who}.${e.authorization ? ` ${e.authorization}` : ''}`,
        e.entity ? `**Tabla principal:** \`${e.entity}\` (Anexo ${ANNEX.data})` : '',
        p(e.params.path, 'Parámetros de ruta'),
        p(e.params.query, 'Query'),
        p(e.params.headers, 'Headers'),
        p(e.params.body, 'Body'),
        requestExample(api, e),
        `**Respuestas:**\n${e.responses.map((r) => `- \`${r.status}\` ${r.description}`).join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    })
    .join('\n\n');
}

function apiAppendix(api) {
  const L = ANNEX.api;
  const matrix = authorizationMatrix(api);
  return [
    `### ${L}.1 Contrato común`,
    apiConventions(api),
    `### ${L}.2 Índice de endpoints (${api.endpoints.length})`,
    endpointsTable(api),
    ...(matrix ? [`### ${L}.3 Matriz de permisos por rol`, matrix] : []),
    `### ${L}.4 Detalle de cada endpoint`,
    endpointDetails(api),
  ].join('\n\n');
}

// ─── Anexo H: interfaz ───────────────────────────────────────────────────────

function navigationDiagram(fe) {
  const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_]/g, '_') || 'x';
  const label = (s) => String(s || '').replace(/["\n\r[\]{}()|<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const ids = new Set(fe.screens.map((s) => s.id));
  const edges = uniq(fe.navigation.filter((n) => ids.has(n.from) && ids.has(n.to) && n.from !== n.to).map((n) => `  ${safe(n.from)} --> ${safe(n.to)}`));
  return ['```mermaid', 'flowchart LR', ...fe.screens.map((s) => `  ${safe(s.id)}["${label(`${code(s.id) ? `${code(s.id)} ` : ''}${s.name}`)}"]`), ...edges, '```'].join('\n');
}

function uiAppendix(fe, api) {
  const L = ANNEX.ui;
  const name = (id) => fe.screens.find((s) => s.id === id)?.name || id;
  const epCodes = (s) => (api ? s.endpoints.map((r) => findEndpoint(api, r)).filter(Boolean).map((e) => endpointLabel(api, e)) : s.endpoints);
  return [
    `Plataforma: **${fe.platform === 'both' ? 'web y móvil' : fe.platform === 'mobile' ? 'móvil' : 'web'}**. ${fe.screens.length} pantallas.`,
    `### ${L}.1 Índice de pantallas`,
    ['| Código | Pantalla | Para qué sirve | Roles | Endpoints |', '|---|---|---|---|---|', ...fe.screens.map((s) => `| ${code(s.id) || '—'} | ${cell(s.name)} | ${cell(s.purpose)} | ${cell(s.roles.join(', ') || 'todos')} | ${joinCodes(epCodes(s))} |`)].join('\n'),
    `### ${L}.2 Mapa de navegación`,
    ...(fe.navigation?.length
      ? [
          navigationDiagram(fe),
          ['| Desde | Hacia | Cuándo |', '|---|---|---|', ...fe.navigation.map((n) => `| ${tag(n.from)}${cell(name(n.from))} | ${tag(n.to)}${cell(name(n.to))} | ${cell(n.trigger) || '—'} |`)].join('\n'),
        ]
      : ['_Sin navegación aprobada._']),
    `### ${L}.3 Detalle de cada pantalla`,
    fe.screens
      .map((s) =>
        [
          `#### ${tag(s.id)}${s.name}`,
          s.purpose,
          `- **Roles:** ${s.roles.join(', ') || 'todos'}`,
          `- **Endpoints:** ${s.endpoints.join(', ') || '—'}`,
          `- **Contenido, de arriba a abajo:**\n${s.components.map((c, i) => `  ${i + 1}. [${c.type}] ${c.label}`).join('\n')}`,
          s.roleVariants.length ? `- **Diferencias por rol:**\n${s.roleVariants.map((v) => `  - **${v.role}:** ${v.differences}`).join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      )
      .join('\n\n'),
  ].join('\n\n');
}

// ─── Anexo K: decisiones de la revisión final ────────────────────────────────

function openIssuesAppendix(openIssues) {
  const list = (openIssues || []).filter((i) => i && i.message);
  if (!list.length) return '_La revisión final de consistencia terminó sin contradicciones ni vacíos pendientes; no hay decisiones adicionales._';
  const title = (k) => STAGES.find((s) => s.key === k)?.title || k;
  return list
    .map((i, n) => {
      const fixes = (i.fixes || []).map((f) => `   - **${title(f.stage)}:** ${stripCaseSections(f.change)}`).join('\n');
      return `${n + 1}. ${stripCaseSections(i.message)}${fixes ? `\n   - **Decisión a implementar:**\n${fixes.replace(/^ {3}- /gm, '     - ')}` : ''}`;
    })
    .join('\n');
}

// ─── Arquitectura: anexos ────────────────────────────────────────────────────

/** Nombre del patrón en el entregable: sin etiquetas del catálogo ("escenario nuevo"). */
const patternName = (sc) => sc.docName || sc.name.replace(/\s*\(escenario nuevo\)/i, '');

function alternativesAppendix(arch) {
  const sc = SCENARIOS.find((s) => s.id === arch.selectedId);
  const evals = arch.evaluations || [];
  const name = (id) => {
    const s = SCENARIOS.find((x) => x.id === id);
    return s ? patternName(s) : id;
  };
  return [
    sc
      ? `**Elegida: ${patternName(sc)}.** Es el patrón general; las tecnologías, versiones y proveedores concretos son los de los Anexos ${ANNEX.identity} a ${ANNEX.operations} y mandan sobre el nombre del patrón.`
      : '_Sin escenario seleccionado._',
    ...(arch.recommendationReason ? [`**Por qué:** ${arch.recommendationReason}`] : []),
    ...(evals.length
      ? [
          'Se evaluaron estas alternativas contra los requisitos del producto (puntaje de 1 a 5 según su ajuste):',
          ['| Alternativa | Ajuste | Evaluación | A favor | En contra |', '|---|---|---|---|---|', ...[...evals].sort((a, b) => (b.scenarioId === arch.selectedId) - (a.scenarioId === arch.selectedId) || b.fitScore - a.fitScore).map((e) => `| ${e.scenarioId === arch.selectedId ? '**' + cell(name(e.scenarioId)) + ' (elegida)**' : cell(name(e.scenarioId))} | ${e.fitScore}/5 | ${cell(e.justification)} | ${cell(e.pros.join('; ')) || '—'} | ${cell(e.cons.join('; ')) || '—'} |`)].join('\n'),
        ]
      : []),
  ].join('\n\n');
}

function identityAppendix(arch) {
  const L = ANNEX.identity;
  const a = arch.auth || {};
  return [
    [`### ${L}.1 Identidad`, prose(a.identity)],
    [`### ${L}.2 Sesión`, prose(a.session)],
    [`### ${L}.3 Autorización y roles`, prose(a.permissions)],
    [`### ${L}.4 SSO`, prose(a.sso)],
  ]
    .map((x) => x.join('\n\n'))
    .join('\n\n');
}

function capabilitiesAppendix(arch) {
  const { CAPABILITIES } = STAGES.find((s) => s.key === 'ARCHITECTURE');
  return Object.entries(CAPABILITIES)
    .map(([k, c], i) => `### ${ANNEX.capabilities}.${i + 1} ${c.label}\n\n*Resuelve: ${c.ask}.*\n\n${prose(arch.capabilities?.[k])}`)
    .join('\n\n');
}

function operationsAppendix(arch) {
  const o = arch.operations || {};
  const L = ANNEX.operations;
  return [
    `### ${L}.1 Contenedores y versiones`,
    prose(o.docker),
    `### ${L}.2 Despliegue, pruebas y comandos de operación`,
    prose(o.deployment),
    `### ${L}.3 Ambientes`,
    o.environments?.length ? o.environments.map((e) => `- ${e}`).join('\n') : '_Sin definir._',
    `### ${L}.4 Observabilidad y límites de uso`,
    prose(o.observability),
  ].join('\n\n');
}

function appendix(kind, approved, openIssues) {
  const mvp = approved.MVP?.data;
  const db = approved.DATABASE?.data;
  const api = approved.API?.data;
  const fe = approved.FRONTEND?.data;
  const arch = approved.ARCHITECTURE?.data;
  const h = (k, t) => `## Anexo ${ANNEX[k]} — ${t}`;

  if (kind === 'SPECIFICATION') {
    return [
      h('requirements', 'Funcionalidades, requisitos y reglas de negocio'),
      mvp ? requirementsAppendix(mvp) : '_Sin MVP aprobado._',
      h('useCases', 'Casos de uso'),
      mvp?.useCases?.length ? useCasesAppendix(mvp) : '_Sin casos de uso aprobados._',
      h('edgeCases', 'Casos borde'),
      mvp ? edgeCasesAppendix(mvp) : '_Sin casos borde aprobados._',
      h('acceptance', 'Criterios de aceptación'),
      mvp?.acceptanceCriteria?.length ? acceptanceAppendix(mvp) : '_Sin criterios de aceptación aprobados._',
      h('trace', 'Matriz de trazabilidad'),
      traceAppendix(approved),
      h('data', 'Modelo de datos'),
      db ? dataAppendix(db) : '_Sin modelo aprobado._',
      h('api', 'API'),
      api ? apiAppendix(api) : '_Sin API aprobada._',
      h('ui', 'Pantallas y navegación'),
      fe ? uiAppendix(fe, api) : '_Sin frontend aprobado._',
      h('tests', 'Plan de pruebas'),
      testPlanMarkdown(buildTestPlan(approved), {
        compact: true,
        letter: ANNEX.tests,
        refs: { rules: `${ANNEX.requirements}.3`, api: ANNEX.api, sql: ANNEX.data, flow: `${ANNEX.requirements}.0`, screens: ANNEX.ui },
        edgeCasesIn: mvp?.edgeCases?.length ? ANNEX.edgeCases : null,
        onDelete: db?.entities?.flatMap((e) => e.attributes.filter((a) => a.references).map((a) => a.onDelete || 'RESTRICT')),
      }),
      h('assumptions', 'Supuestos confirmados'),
      assumptionsMarkdown(approved, STAGES),
      h('review', 'Decisiones de la revisión final'),
      openIssuesAppendix(openIssues),
    ].join('\n\n');
  }

  const extra = (openIssues || []).some((i) => i?.fixes?.length) ? `, más lo que agreguen las decisiones de la revisión final del Anexo ${ANNEX.review}` : '';
  return [
    h('alternatives', 'Alternativas evaluadas y arquitectura elegida'),
    arch ? alternativesAppendix(arch) : '_Sin arquitectura aprobada._',
    h('identity', 'Identidad, sesión y autorización'),
    arch ? identityAppendix(arch) : '_Sin arquitectura aprobada._',
    h('capabilities', 'Capacidades del sistema'),
    arch ? capabilitiesAppendix(arch) : '_Sin arquitectura aprobada._',
    h('operations', 'Operación: contenedores, despliegue, ambientes y observabilidad'),
    arch ? operationsAppendix(arch) : '_Sin arquitectura aprobada._',
    h('env', 'Variables de entorno'),
    arch?.operations.envVars.length
      ? `Ningún valor secreto va en el repositorio ni en el cliente.\n\n| Variable | Descripción |\n|---|---|\n${arch.operations.envVars.map((v) => `| \`${v.name}\` | ${cell(v.description)} |`).join('\n')}`
      : '_No definidas._',
    h('contracts', 'Contratos que viven en la Especificación del producto'),
    [
      'Para que exista **una sola fuente de verdad**, estos contratos no se repiten aquí; están en la Especificación del producto, que se entrega junto con este documento:',
      `- **Modelo de datos** (resumen, relaciones y SQL completo): Anexo ${ANNEX.data}${db ? ` — ${db.entities.length} tablas: ${db.entities.map((e) => `\`${e.name}\``).join(', ')}${extra}.` : '.'}`,
      `- **API** (contrato común, permisos por rol, parámetros, validaciones y respuestas): Anexo ${ANNEX.api}${api ? ` — ${api.endpoints.length} endpoints bajo \`${api.baseUrl}\`${extra}.` : '.'}`,
      `- **Reglas de negocio y recorrido principal:** Anexo ${ANNEX.requirements}; **pantallas:** Anexo ${ANNEX.ui}; **trazabilidad:** Anexo ${ANNEX.trace}.`,
      `- **Supuestos** confirmados: Anexo ${ANNEX.assumptions}.`,
    ].join('\n'),
  ].join('\n\n');
}

// ─── Mapa de dónde está cada cosa ────────────────────────────────────────────

function hasNonFunctional(approved) {
  return Boolean(approved.MVP?.data?.requirements?.nonFunctional?.length);
}

function annexMap(kind, approved) {
  const A = ANNEX;
  const rows =
    kind === 'SPECIFICATION'
      ? [
          ['Funcionalidades, recorrido, requisitos y reglas de negocio', `Anexo ${A.requirements}`],
          ['Requisitos no funcionales', hasNonFunctional(approved) ? `Anexo ${A.requirements}.5` : 'Sección «Requisitos no funcionales»'],
          ['Casos de uso', `Anexo ${A.useCases}`],
          ['Casos borde', `Anexo ${A.edgeCases}`],
          ['Criterios de aceptación', `Anexo ${A.acceptance}`],
          ['Qué requisito se implementa en qué pantalla, endpoint y tabla', `Anexo ${A.trace}`],
          ['Modelo de datos (resumen y SQL)', `Anexo ${A.data}`],
          ['Endpoints, contrato común y permisos por rol', `Anexo ${A.api}`],
          ['Pantallas y navegación', `Anexo ${A.ui}`],
          ['Pruebas', `Anexo ${A.tests}`],
          ['Supuestos', `Anexo ${A.assumptions}`],
          ['Decisiones de la revisión final', `Anexo ${A.review}`],
          ['Tecnologías, identidad, archivos, tareas de fondo, avisos, despliegue y operación', 'Arquitectura definitiva'],
        ]
      : [
          ['Alternativas evaluadas y patrón elegido', `Anexo ${A.alternatives}`],
          ['Identidad, sesión, autorización y SSO', `Anexo ${A.identity}`],
          ['Archivos, tareas de fondo, avisos, IA, documentos, concurrencia y protección de datos', `Anexo ${A.capabilities}`],
          ['Contenedores, versiones, despliegue, ambientes y observabilidad', `Anexo ${A.operations}`],
          ['Variables de entorno', `Anexo ${A.env}`],
          ['Esquema SQL, endpoints, pantallas, reglas y criterios', `Especificación del producto (Anexo ${A.contracts})`],
        ];
  return ['## Dónde está cada cosa', '', '| Tema | Dónde |', '|---|---|', ...rows.map(([a, b]) => `| ${a} | ${b} |`)].join('\n');
}

// ─── Prompts del cuerpo ──────────────────────────────────────────────────────

/**
 * Códigos que las decisiones aprobadas citan pero que ningún anexo define
 * (datos y escenarios de prueba que vienen del caso: MED01, EX02, E06…).
 * Solo el cuerpo puede definirlos, así que se le piden uno por uno.
 */
function codesToDefine(approved) {
  const text = JSON.stringify(Object.fromEntries(Object.entries(approved).map(([k, v]) => [k, v?.data])));
  const defined = new Set([...text.matchAll(/"(?:id|code)":\s*"([^"]+)"/g)].map((m) => m[1]));
  const family = (c) => c.match(/^[A-Z]+/)[0];
  const definedFamilies = new Set([...defined].filter((c) => /^[A-Z]+-?\d/.test(c)).map(family));
  const cited = new Set([...text.matchAll(/\b([A-Z]{1,4}\d{2,3})\b/g)].map((m) => m[1]));
  return [...cited].filter((c) => !defined.has(c) && !definedFamilies.has(family(c)) && family(c) !== 'S').sort();
}

/** Secciones del cuerpo. La especificación se redacta en dos llamadas (panorama + guía de funcionamiento). */
function bodySections(kind, approved, part = 'main') {
  const A = ANNEX;
  if (kind === 'ARCHITECTURE') {
    return [
      'Resumen de la arquitectura elegida y por qué (un párrafo: qué problema del producto resuelve el patrón; las alternativas descartadas están en el Anexo L, no las repitas)',
      'Vista general de componentes y comunicación (diagrama `mermaid` flowchart con cada proceso, almacenamiento y servicio externo aprobado; luego una tabla «Componente | Responsabilidad | Tecnología y versión | Dónde corre»)',
      'Stack tecnológico (tabla «Capa | Tecnología | Versión» con TODAS las versiones aprobadas, una sola vez en el documento; luego tabla «Plataforma | Versiones compatibles | Limitaciones» con sistemas operativos móviles, navegadores de escritorio y navegadores móviles —la página pública del resumen se abre en el teléfono del médico—, y las restricciones reales de notificaciones de cada una)',
      'Organización del backend (módulos, qué tablas y endpoints posee cada uno —por código—, y cómo se comunican: llamadas internas o transacciones compartidas)',
      'Clientes web y móvil (cómo consumen la API, dónde guardan la sesión, qué no guardan, y la limitación real de notificaciones por plataforma)',
      'Flujos críticos de punta a punta (para cada uno, un diagrama `mermaid` sequenceDiagram y 3 a 6 líneas: (a) una toma programada desde que se crea hasta el aviso al cuidador y la confirmación tardía; (b) la carga de un documento con extracción por IA y revisión humana; (c) la generación, apertura y revocación de un resumen compartido. Usa solo componentes, endpoints y tablas aprobados)',
      'Preguntas de arquitectura respondidas (responde en una o dos frases cada una, citando dónde está el detalle: ¿dónde se ejecutan las tareas cuando nadie tiene abierta la app? ¿cómo se recuperan después de un reinicio? ¿cómo se evitan duplicados de tomas, avisos y descuentos? ¿cómo se protege el acceso a originales compartidos? ¿qué pasa si falla la IA, el canal de notificaciones o el almacenamiento? ¿dónde se generan los PDF y cómo se invalidan los enlaces?)',
      'Concurrencia, versiones e idempotencia (orden de bloqueo, operaciones repetibles y conflictos de versión, con un ejemplo concreto)',
      'Protección de datos y seguridad (qué se cifra, dónde están los secretos, qué no se registra en logs, respaldo, retención y eliminación: quién la ejecuta y qué pasa con originales, derivados, auditoría y copias de respaldo)',
      'Pruebas automatizadas y CI (frameworks por capa, qué corre en cada push y los comandos para correrlas en local)',
      'Riesgos técnicos y limitaciones conocidas',
      'Pasos para levantar el proyecto desde cero (requisitos previos —incluido el hardware del servidor de IA si aplica— y, en bloques de código separados y con comandos exactos: (a) servidor y web, (b) clientes móviles iOS y Android, (c) servicio de IA, (d) restaurar las semillas ficticias y avanzar el reloj de prueba, (e) correr las pruebas de cada capa; usa los comandos aprobados y, donde no haya uno aprobado, la convención del stack marcada «(convención)»)',
    ];
  }
  if (part === 'guide') {
    return [
      `Cómo funciona el producto (un apartado ### por cada objeto con ciclo de vida definido en las reglas de negocio —por ejemplo perfil, invitación o acceso, documento y examen, tratamiento y su pauta, toma, alerta y su envío, resumen y su enlace—: 2 a 4 líneas de explicación y un diagrama \`mermaid\` stateDiagram-v2 con EXACTAMENTE los estados y transiciones que dicen las reglas; cada transición lleva como etiqueta el evento y el código RN que la define)`,
      'Ejemplos resueltos (4 a 6 cálculos paso a paso con los valores que aparecen en las reglas, casos borde y criterios aprobados: por ejemplo, cuántas ocurrencias genera una pauta y cuándo es la última, cuándo se crea el aviso por falta de confirmación aunque se posponga, cómo se calcula la cobertura de inventario y cuándo avisa, cuándo vence un enlace; cada paso cita la regla RN que aplica)',
      'Parámetros del sistema (tabla «Parámetro | Valor | Qué controla | Regla que lo define» con todos los límites numéricos, plazos, tamaños, intentos, zonas horarias y formatos aprobados; solo valores que aparecen en los datos aprobados)',
      'Correspondencia conceptual con HL7 FHIR (tabla «Tabla del modelo | Recurso FHIR R4 equivalente | Diferencias y límites», solo para las tablas clínicas o de comunicación; luego 2 a 3 líneas: es una guía de diseño para una integración futura, no hay API FHIR ni certificación, y una toma declarada por la familia no equivale a una administración verificada por un profesional)',
      'Glosario (tabla «Término | Significado en este producto», 15 a 30 términos: estados, roles y conceptos del dominio tal como se usan en las reglas)',
    ];
  }
  return [
    'Resumen (qué es, para quién y qué entrega el MVP, en un párrafo)',
    'Problema, contexto y necesidad',
    'Usuarios y roles (tabla con cada rol, quién es en el caso, qué necesita y qué puede hacer; el permiso exacto por operación está en el Anexo G.3)',
    'Resultados esperados y métricas de éxito',
    `Alcance y clasificación de la entrega (tabla «Funcionalidad | Clasificación | Qué significa en esta entrega» usando F01… del Anexo ${A.requirements}.1, con clasificación exactamente una de: «P0 — se implementa», «P1 — ampliación no incluida», «Simulación», «Visión futura», «Excluido»; luego una línea con lo que NUNCA hace el producto)`,
    'Recorrido principal (narrativa breve por etapas, citando R01…; los pasos literales están en el Anexo A.0)',
    'Privacidad, consentimiento y contexto normativo (qué datos son sensibles y por qué, cómo se separan consentimiento de cuenta, autorización del paciente y decisión de compartir, qué ocurre al retirar, archivar o pedir eliminación —citando las reglas RN—, y en 2 a 3 líneas el marco legal que el caso menciona con sus leyes, fechas de vigencia y la aclaración de que el ejercicio no acredita cumplimiento normativo)',
    ...(hasNonFunctional(approved) ? [] : ['Requisitos no funcionales (transcribe los del documento base con su código y métrica)']),
    'Datos de prueba (conjunto ficticio COMPLETO con sus identificadores; si el documento base trae uno, transcríbelo)',
    'Estrategia de pruebas (frameworks según la arquitectura, cómo se organizan, uso de reloj controlado y dobles de los proveedores externos; los casos están en el Anexo I)',
  ];
}

/** Numeración: la guía de la especificación continúa después de las secciones del panorama. */
function bodyStructure(kind, project, approved, part = 'main') {
  const sections = bodySections(kind, approved, part);
  const start = kind === 'SPECIFICATION' && part === 'guide' ? bodySections(kind, approved, 'main').length : 0;
  const lines = sections.map((t, i) => `## ${start + i + 1}. ${t}`);
  return part === 'guide' ? lines.join('\n') : [`# ${project.name} — ${TITLES[kind]}`, ...lines].join('\n');
}

const MERMAID_RULES = `DIAGRAMAS MERMAID (se renderizan automáticamente; un error de sintaxis rompe el diagrama):
- Bloques \`\`\`mermaid … \`\`\`. stateDiagram-v2: identificadores de estado SIN espacios, tildes ni ñ (ej.: SinConfirmar); si el nombre visible lleva espacios o tildes, decláralo con \`state "Sin confirmar" as SinConfirmar\`. Transiciones \`A --> B : evento (RN15)\`; inicio y fin con [*]. La etiqueta no lleva dos puntos, punto y coma, comillas, llaves ni corchetes.
- flowchart: nodos \`id["Texto"]\` con id sin espacios; etiquetas de flecha \`-->|texto|\` sin barras verticales ni comillas internas.
- sequenceDiagram: \`participant X as Nombre\`; mensajes \`X->>Y: texto\` sin punto y coma.`;

function buildDocumentMessages(kind, project, approvedRaw, part = 'main') {
  const approved = prepare(approvedRaw);
  const data = Object.entries(approved)
    .map(([k, v]) => `### ${k}\n${JSON.stringify(v.data)}`)
    .join('\n\n');
  const sc = SCENARIOS.find((s) => s.id === approved.ARCHITECTURE?.data.selectedId);
  const api = approved.API?.data;
  const toDefine = codesToDefine(approved);
  const spec = kind === 'SPECIFICATION';
  const guide = spec && part === 'guide';
  const structure = bodyStructure(kind, project, approved, part);
  const budget = guide ? '12.000' : spec ? '12.000' : '16.000';

  const annexList = spec
    ? `Anexos que agrega el sistema (cítalos por su letra): ${ANNEX.requirements} funcionalidades, recorrido (A.0), requisitos (A.2), reglas (A.3), integraciones (A.4) y RNF (A.5); ${ANNEX.useCases} casos de uso; ${ANNEX.edgeCases} casos borde; ${ANNEX.acceptance} criterios de aceptación; ${ANNEX.trace} trazabilidad; ${ANNEX.data} modelo de datos y SQL; ${ANNEX.api} API (G.3 permisos por rol); ${ANNEX.ui} pantallas; ${ANNEX.tests} pruebas; ${ANNEX.assumptions} supuestos; ${ANNEX.review} decisiones de la revisión final.`
    : `Anexos de este documento (los agrega el sistema; cítalos por su letra): ${ANNEX.alternatives} alternativas evaluadas; ${ANNEX.identity} identidad, sesión y autorización; ${ANNEX.capabilities} capacidades (archivos, tareas de fondo, notificaciones, IA, documentos y enlaces, concurrencia, protección de datos); ${ANNEX.operations} contenedores, despliegue, ambientes y observabilidad; ${ANNEX.env} variables de entorno. De la Especificación del producto: ${ANNEX.requirements} reglas y recorrido, ${ANNEX.data} modelo de datos, ${ANNEX.api} API, ${ANNEX.ui} pantallas.`;

  const content = `Eres un arquitecto de software y redactor técnico. Escribes en español de Chile, claro y preciso, un documento Markdown AUTOCONTENIDO: una IA o un desarrollador SIN acceso a conversaciones previas debe entender el sistema leyendo de arriba abajo y poder implementarlo solo con este documento y su hermano. Usa exclusivamente las decisiones aprobadas que se entregan; no inventes funcionalidades, reglas, tablas, endpoints ni tecnologías (la única excepción son los datos de prueba, que puedes tomar del documento base del cliente). Cita un supuesto (S01, ARQ-S03…) solo si SU texto contiene esa misma decisión.
OBJETIVO DE CALIDAD: el documento se evaluará por completitud, precisión, consistencia y CLARIDAD. Explica primero el propósito en lenguaje simple y después el detalle; usa tablas y diagramas cuando ordenen la información; cada afirmación debe poder rastrearse a un código aprobado.
REGLAS DEL ENTREGABLE:
- No cites secciones del documento base ("§", "sección 8.2", "documento base") ni menciones etapas, conversaciones o la herramienta con que se definió: escribe directamente el contenido de la decisión.
- Usa exactamente los nombres de tablas, columnas, rutas, roles y códigos (RN, API, CU, CA, UI, BD…) de los datos aprobados; no inventes abreviaturas ni alias.${api ? `\n- La API vive bajo \`${api.baseUrl}\`: no propongas otro prefijo ni versión.` : ''}
- Todo código que cites debe estar definido en los anexos o en este cuerpo: nunca dejes un código sin definir.${spec && !guide && toDefine.length ? `\n- Los anexos citan estos códigos y ninguno los define: defínelos TODOS en «Datos de prueba» (cada uno con su identificador y su contenido, tomados del documento base): ${toDefine.join(', ')}.` : ''}
- UNA SOLA VERSIÓN DE CADA REGLA: el texto normativo completo está en los anexos. El cuerpo EXPLICA cómo encajan las piezas y por qué, con ejemplos, tablas de síntesis y diagramas, citando siempre el código (RN15, API31, UI12). Al citar un valor (un plazo, un límite) cópialo EXACTO de los datos aprobados; nunca lo redondees ni lo cambies.
- Si un dato aprobado no alcanza para una sección, escribe lo que sí está aprobado; no rellenes. Para detalles operativos menores que no fueron decididos (nombres de scripts, comandos de prueba en local) usa la convención estándar del stack aprobado y márcala «(convención)». Nunca escribas «no definido» para algo que se puede deducir de lo aprobado.
- Si dos datos aprobados parecen no calzar, explica cuál rige (el más específico) en una línea dentro de la sección donde aparece, sin dejar dos versiones.
- Los pasos del recorrido principal se citan como R01, R02… (Anexo ${ANNEX.requirements}.0).
- ${annexList}${spec ? '\n- El cuerpo NO tiene secciones para casos de uso, reglas, casos borde, modelo de datos, API, pantallas ni criterios: viven en los anexos y el sistema agrega un mapa de dónde está cada cosa. Puedes resumirlos en tablas de síntesis cuando expliques cómo funciona algo, siempre citando el código.' : '\n- NO repitas la Especificación del producto (problema, usuarios, reglas, endpoints, pantallas, casos borde, datos de prueba, criterios): cita sus códigos. Los textos completos de identidad, capacidades y operación están en los Anexos M, N y O: el cuerpo los ORGANIZA y EXPLICA (tablas, diagramas, respuestas), sin contradecirlos.'}
- Extensión: el texto que escribas debe caber en unos ${budget} caracteres sin contar los bloques de diagramas.${sc ? `\nArquitectura seleccionada: ${patternName(sc)}. Es solo el patrón general: las tecnologías, proveedores y despliegue concretos salen de las decisiones aprobadas (ARCHITECTURE: auth, operations, capabilities, assumptions); no agregues tecnologías que no estén aprobadas.` : ''}
${MERMAID_RULES}
${guide ? 'Devuelve SOLO el Markdown de ESTAS secciones, con estos mismos títulos y números (no agregues título de documento ni otras secciones):' : 'Devuelve SOLO el Markdown con esta estructura (los anexos los agrega el sistema después, no los escribas):'}
${structure}`;

  return [
    { role: 'system', content },
    {
      role: 'user',
      content: `Decisiones aprobadas del proyecto "${project.name}":\n\n${data}${project.brief && !guide ? `\n\nComo referencia del caso (para contexto, ejemplos y terminología; las decisiones aprobadas mandan si difieren):${briefBlock(project)}` : ''}`,
    },
  ];
}

/** Llamadas a la IA necesarias para los dos documentos (se ejecutan en paralelo). */
function documentJobs(project, approved) {
  return [
    { kind: 'SPECIFICATION', part: 'main', messages: buildDocumentMessages('SPECIFICATION', project, approved, 'main') },
    { kind: 'SPECIFICATION', part: 'guide', messages: buildDocumentMessages('SPECIFICATION', project, approved, 'guide') },
    { kind: 'ARCHITECTURE', part: 'main', messages: buildDocumentMessages('ARCHITECTURE', project, approved, 'main') },
  ];
}

// ─── Limpieza del texto de la IA ─────────────────────────────────────────────

/**
 * Quita las citas al documento base del cliente ("§§8.2, 13", "documento
 * base, §4"): la IA que implementa nunca recibe ese documento.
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
  'operations.deployment': `el procedimiento de despliegue (Arquitectura, Anexo ${ANNEX.operations})`,
  'operations.docker': `la configuración de contenedores (Arquitectura, Anexo ${ANNEX.operations})`,
  'operations.envVars': `las variables de entorno (Arquitectura, Anexo ${ANNEX.env})`,
  'operations.environments': `los ambientes (Arquitectura, Anexo ${ANNEX.operations})`,
  'operations.observability': `la observabilidad (Arquitectura, Anexo ${ANNEX.operations})`,
  auth: `la autenticación (Arquitectura, Anexo ${ANNEX.identity})`,
  capabilities: `las capacidades del sistema (Arquitectura, Anexo ${ANNEX.capabilities})`,
  requirements: `los requisitos (Especificación, Anexo ${ANNEX.requirements})`,
};

/**
 * Corrige los errores de sintaxis Mermaid más comunes de la IA: identificadores
 * de estado con espacios o tildes y etiquetas con caracteres reservados.
 */
function sanitizeMermaid(md) {
  const ascii = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/gi, 'n');
  const stateId = (s) => {
    const t = s.trim();
    if (t === '[*]') return t;
    return ascii(t).replace(/[^A-Za-z0-9_]/g, '') || 'Estado';
  };
  return String(md).replace(/```mermaid\n([\s\S]*?)```/g, (block, body) => {
    if (!/^\s*stateDiagram/.test(body)) return block;
    const lines = body.split('\n').map((line) => {
      if (/^\s*stateDiagram/.test(line)) return 'stateDiagram-v2';
      const decl = line.match(/^(\s*)state\s+"([^"]*)"\s+as\s+(.+?)\s*$/);
      if (decl) return `${decl[1]}state "${decl[2].replace(/[:;]/g, ' ')}" as ${stateId(decl[3])}`;
      const tr = line.match(/^(\s*)(\[\*\]|[^-:\n]+?)\s*-->\s*(\[\*\]|[^:\n]+?)\s*(?::\s*(.*))?$/);
      if (tr) {
        const lbl = tr[4] ? ` : ${tr[4].replace(/[:;"{}[\]#]/g, ' ').replace(/\s+/g, ' ').trim()}` : '';
        return `${tr[1]}${stateId(tr[2])} --> ${stateId(tr[3])}${lbl}`;
      }
      return line;
    });
    return '```mermaid\n' + lines.join('\n') + '```';
  });
}

/** Limpia el cuerpo de la IA: sin instrucciones entre paréntesis en los títulos, sin citas al caso, Mermaid válido. */
function cleanBody(body) {
  return sanitizeMermaid(stripSourceRefs(String(body || '').trim().replace(/^(#{2,3} \d+[a-z]?\.[^(\n]*?)\s*\([^\n]*\)\s*$/gm, '$1')));
}

/** Un anexo del documento hermano se cita con su nombre, para que nadie lo busque en el documento equivocado. */
const SPEC_LETTERS = new Set(['requirements', 'useCases', 'edgeCases', 'acceptance', 'trace', 'data', 'api', 'ui', 'tests', 'assumptions', 'review'].map((k) => ANNEX[k]));
function crossDocRefs(kind, md) {
  const other = kind === 'SPECIFICATION' ? 'Arquitectura' : 'Especificación';
  const foreign = (l) => (kind === 'SPECIFICATION' ? !SPEC_LETTERS.has(l) : SPEC_LETTERS.has(l));
  return md.replace(/(Especificación(?: del producto)?,?\s*\(?|Arquitectura(?: definitiva)?,?\s*\(?)?\bAnexo ([A-Q])((?:\.\d+)?)\b(?!\s*\((?:Especificación|Arquitectura))/g, (m, pre, l, sub) =>
    pre || !foreign(l) ? m : `Anexo ${l}${sub} (${other})`
  );
}

/**
 * Arma el documento: título, cómo usarlo, leyenda de códigos, índice,
 * cuerpo (IA), mapa de dónde está cada cosa y anexos determinísticos.
 * `guideBody` es la segunda parte del cuerpo de la especificación.
 */
function assemble(kind, body, approvedRaw, openIssues = [], guideBody = '') {
  const approved = prepare(approvedRaw);
  let text = cleanBody(body);
  const guide = cleanBody(guideBody).replace(/^#\s[^\n]*\n+/, '');
  if (guide) text = `${text}\n\n${guide}`;

  const firstLine = text.split('\n')[0];
  const title = /^#\s/.test(firstLine) ? firstLine : '';
  const rest = title ? text.slice(firstLine.length).trim() : text;

  const annexes = crossDocRefs(kind, stripSourceRefs(appendix(kind, approved, openIssues)));
  const map = annexMap(kind, approved);
  const legend = codeLegend(kind, approved);
  const toc = tableOfContents(`${rest}\n\n${map}\n\n${annexes}`);
  const head = [title, implementerNotes(kind, approved, openIssues), legend, toc].filter(Boolean).join('\n\n');
  return `${head}\n\n---\n\n${rest}\n\n${map}\n\n---\n\n${annexes}\n`;
}

module.exports = {
  TITLES,
  ANNEX,
  buildDocumentMessages,
  documentJobs,
  assemble,
  endpointsTable,
  implementerNotes,
  stripSourceRefs,
  stripCaseSections,
  sanitizeMermaid,
  withFlowCodes,
  remapLegacyText,
  tableOfContents,
  anchor,
};
