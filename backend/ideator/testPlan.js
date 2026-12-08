/**
 * Plan de pruebas del PRODUCTO que se está definiendo (no del Ideator).
 *
 * Se deriva de forma determinística de las decisiones APROBADAS de cada
 * etapa, así siempre está sincronizado con ellas y crece a medida que el
 * equipo aprueba etapas:
 *
 *  UNITARIAS (una pieza aislada de lógica, sin interfaz ni red):
 *   - cada regla de negocio (MVP)
 *   - restricciones del modelo de datos: obligatorios, unicidad, FK y qué
 *     pasa al eliminar el registro referenciado (Base de datos)
 *   - cada validación declarada en los parámetros de la API (API)
 *   - la política de acceso de cada endpoint con roles o reglas (API)
 *
 *  FUNCIONALES (un caso de uso completo, como lo vive el usuario):
 *   - el recorrido principal de punta a punta (MVP)
 *   - cada caso borde con su comportamiento esperado (MVP)
 *   - cada respuesta documentada de cada endpoint: éxito y errores (API)
 *   - lo que cambia en cada pantalla según el rol (Frontend)
 *
 * La pestaña "Pruebas" de cada proyecto lo muestra y el documento de
 * especificación lo incluye como Anexo I, para que la IA que implemente el
 * producto escriba esas pruebas automatizadas.
 */
const { arr, code } = require('./util');

/**
 * Algunos criterios solo se demuestran con dispositivos o proveedores reales
 * (un push que llega a un teléfono, la precisión de la IA real). Decir "todo
 * automatizado" a secas contradice esos criterios; esta regla dice qué hace
 * cada parte.
 */
const EVIDENCE_RULE =
  'Cuando un criterio exige un dispositivo, un proveedor o una condición real del entorno (por ejemplo, la entrega de una notificación en un teléfono físico, la precisión de la IA con sus documentos de prueba, el reinicio de un proceso o una red degradada), la prueba automatizada verifica el comportamiento de la aplicación con un doble o una simulación, y la parte real se demuestra con una **evidencia manual registrada**; ninguna prueba automatizada depende del proveedor o del entorno real para pasar.';

const STATUS_SCENARIO = {
  200: 'Solicitud válida',
  201: 'Datos válidos: se crea el recurso',
  202: 'Solicitud aceptada para procesarse',
  204: 'Operación exitosa sin contenido',
  400: 'Body o parámetros mal formados',
  401: 'Sin sesión o con token inválido/expirado',
  403: 'Usuario autenticado sin el rol o los permisos requeridos',
  404: 'El recurso no existe (o el usuario no puede saber que existe)',
  409: 'Conflicto con el estado actual del recurso',
  422: 'Datos con formato correcto que no cumplen las validaciones',
  429: 'Se superó el límite de solicitudes',
  500: 'Error inesperado del servidor',
  502: 'Falla de un servicio externo',
  503: 'Servicio no disponible',
};

const ON_DELETE = {
  CASCADE: (ref, e) => [`Eliminar un registro de "${ref}" que tiene registros en "${e}"`, `Se eliminan también sus registros de "${e}" (ON DELETE CASCADE)`],
  RESTRICT: (ref, e) => [`Eliminar un registro de "${ref}" que tiene registros en "${e}"`, `Se rechaza: no se puede eliminar mientras tenga "${e}" asociados`],
  'NO ACTION': (ref, e) => [`Eliminar un registro de "${ref}" que tiene registros en "${e}"`, `Se rechaza: no se puede eliminar mientras tenga "${e}" asociados`],
  'SET NULL': (ref, e, a) => [`Eliminar un registro de "${ref}" referenciado desde "${e}"`, `"${e}.${a}" queda en NULL y el registro de "${e}" se conserva`],
};

function buildTestPlan(approved = {}) {
  const mvp = approved.MVP?.data;
  const db = approved.DATABASE?.data;
  const api = approved.API?.data;
  const fe = approved.FRONTEND?.data;
  const unit = [];
  const functional = [];
  const u = (area, stage, scenario, expected) => unit.push({ area, stage, scenario, expected });
  const f = (area, stage, scenario, expected) => functional.push({ area, stage, scenario, expected });

  // ── Unitarias ──────────────────────────────────────────────────────────
  arr(mvp?.requirements?.businessRules).forEach((r) =>
    u('Reglas de negocio', 'MVP', r.description, 'Se cumple la regla; un intento de violarla se rechaza con un error claro y sin guardar cambios')
  );

  arr(db?.entities).forEach((e) => {
    const area = `Modelo de datos · ${e.name}`;
    const required = e.attributes.filter((a) => a.required && !a.primaryKey && a.default == null).map((a) => a.name);
    if (required.length) {
      u(area, 'DATABASE', `Crear un registro de "${e.name}" sin los campos obligatorios (${required.join(', ')})`, 'Se rechaza indicando cada campo obligatorio que falta');
    }
    e.attributes
      .filter((a) => a.unique && !a.primaryKey)
      .forEach((a) => u(area, 'DATABASE', `Crear dos registros de "${e.name}" con el mismo "${a.name}"`, 'El segundo se rechaza por unicidad (no se duplica)'));
    arr(e.indexes)
      .filter((i) => i.unique && i.columns.length > 1)
      .forEach((i) => u(area, 'DATABASE', `Crear dos registros de "${e.name}" con la misma combinación (${i.columns.join(', ')})`, 'El segundo se rechaza por unicidad compuesta'));
    e.attributes
      .filter((a) => a.references)
      .forEach((a) => {
        u(area, 'DATABASE', `Crear un registro de "${e.name}" con "${a.name}" que no existe en "${a.references.entity}"`, 'Se rechaza por integridad referencial');
        const rule = ON_DELETE[a.onDelete];
        if (rule) {
          const [scenario, expected] = rule(a.references.entity, e.name, a.name);
          u(area, 'DATABASE', scenario, expected);
        }
      });
  });

  arr(api?.endpoints).forEach((e) => {
    const route = `${e.method} ${api.baseUrl || ''}${e.path}`;
    ['path', 'query', 'headers', 'body'].forEach((where) =>
      arr(e.params?.[where])
        .filter((p) => p.validation)
        .forEach((p) =>
          u(`Validaciones · ${route}`, 'API', `"${p.name}" (${p.type}${p.required ? ', obligatorio' : ''}): ${p.validation}`, 'Acepta los valores válidos y rechaza los inválidos con un mensaje que indica el campo')
        )
    );
    if (e.roles.length || e.authorization) {
      const who = [e.roles.length ? `roles ${e.roles.join(', ')}` : '', e.authorization].filter(Boolean).join('; ');
      u('Autorización', 'API', `Política de acceso de ${route}: ${who}`, 'Devuelve "permitido" solo para quien cumple la regla y "denegado" para todos los demás');
    }
  });

  // ── Funcionales ────────────────────────────────────────────────────────
  if (arr(mvp?.mainFlow).length) {
    const steps = mvp.mainFlow.map((s, i) => `${code(s.id) || i + 1}) ${s.actor ? `${s.actor}: ` : ''}${s.action}`).join(' ');
    f('Recorrido principal', 'MVP', `De punta a punta: ${steps}`, 'El usuario completa el recorrido y obtiene el valor principal; los datos quedan guardados');
  }
  arr(mvp?.edgeCases).forEach((c) => f('Casos borde', 'MVP', `${code(c.id) ? `${code(c.id)} · ` : ''}${c.scenario}`, c.expectedBehavior || 'Comportamiento por definir'));

  arr(api?.endpoints).forEach((e) => {
    const route = `${e.method} ${api.baseUrl || ''}${e.path}`;
    e.responses.forEach((r) => {
      const scenario = r.status >= 400 ? STATUS_SCENARIO[r.status] || r.description : r.description || STATUS_SCENARIO[r.status] || 'Solicitud válida';
      f(`API · ${route}`, 'API', scenario, `Responde ${r.status}${r.description ? `: ${r.description}` : ''}`);
    });
  });

  arr(fe?.screens).forEach((s) =>
    arr(s.roleVariants).forEach((v) =>
      f(`Interfaz · ${s.name}`, 'FRONTEND', `Entrar a "${s.name}" como ${v.role}`, v.differences || 'Ve solo las acciones que le corresponden')
    )
  );

  const number = (list, prefix) => list.map((t, i) => ({ id: `${prefix}-${String(i + 1).padStart(2, '0')}`, ...t }));
  return {
    unit: number(unit, 'TU'),
    functional: number(functional, 'TF'),
    basedOn: ['MVP', 'DATABASE', 'API', 'FRONTEND'].filter((k) => approved[k]),
  };
}

const cell = (v) => String(v ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim() || '—';

function table(list) {
  return ['| ID | Área | Escenario | Resultado esperado |', '|---|---|---|---|', ...list.map((t) => `| ${t.id} | ${cell(t.area)} | ${cell(t.scenario)} | ${cell(t.expected)} |`)].join('\n');
}

/**
 * Filas que se derivan 1:1 de un contrato que ya está escrito en otro anexo
 * (restricciones del SQL, validaciones y códigos de cada endpoint). En el
 * documento final se reemplazan por una regla de cobertura: decir "una
 * prueba por cada restricción del Anexo A" es igual de preciso que listar
 * cientos de filas mecánicas, y deja visibles las pruebas que sí aportan
 * información propia (reglas de negocio, autorización, casos borde, interfaz).
 */
/** Qué hace cada ON DELETE, solo para las acciones que el esquema realmente usa (si no, la regla promete casos que no existen). */
const ON_DELETE_EFFECT = { CASCADE: 'CASCADE borra los registros dependientes', RESTRICT: 'RESTRICT rechaza el borrado', 'NO ACTION': 'NO ACTION rechaza el borrado', 'SET NULL': 'SET NULL deja la columna en NULL' };
function onDeleteText(actions) {
  const used = [...new Set(actions || [])].filter((a) => ON_DELETE_EFFECT[a]);
  if (actions && !used.length) return '';
  const list = used.length ? used : Object.keys(ON_DELETE_EFFECT);
  return ` y por cada ON DELETE (${list.map((a) => ON_DELETE_EFFECT[a]).join('; ')})`;
}

/** Lo que el propio MVP marca fuera de esta entrega no se prueba: se nombra en una línea en vez de describirlo. */
const OUT_OF_SCOPE = /^\s*fuera (?:del mvp|de esta entrega)\b/i;

/** Letras de los anexos que citan las reglas de cobertura (por defecto, las del plan descargable). */
const DEFAULT_REFS = { rules: 'J.3', api: 'C', sql: 'A', flow: 'J.0', screens: 'D' };

const derivedRules = (R) => [
  { match: (t) => t.area === 'Reglas de negocio', area: 'Reglas de negocio', kind: 'Unitaria', rule: `Por cada regla RN del Anexo ${R.rules}: un caso que la cumple y uno que intenta violarla; la violación se rechaza con un error claro y sin guardar cambios.` },
  { match: (t) => t.area === 'Autorización', area: 'Autorización', kind: 'Unitaria', rule: `Por cada endpoint del Anexo ${R.api} con roles o regla de autorización: la política devuelve "permitido" solo para quien la cumple y "denegado" para todos los demás (incluido otro usuario sin acceso al recurso).` },
  { match: (t) => t.area.startsWith('Modelo de datos'), area: 'Modelo de datos', kind: 'Unitaria', rule: (o) => `Por cada tabla del Anexo ${R.sql}: una prueba por columna NOT NULL sin default (rechaza el registro sin ella), por cada UNIQUE simple o compuesto (rechaza el duplicado), por cada FK (rechaza la referencia inexistente)${onDeleteText(o.onDelete)}. Además, una prueba por cada regla escrita en el comentario de la tabla.` },
  { match: (t) => t.area.startsWith('Validaciones'), area: 'Validaciones de entrada', kind: 'Unitaria', rule: `Por cada parámetro del Anexo ${R.api} que tiene "Validación": un valor válido se acepta y uno inválido se rechaza con un mensaje que nombra el campo.` },
  { match: (t) => t.area.startsWith('API ·'), area: 'Respuestas de la API', kind: 'Funcional', rule: `Por cada endpoint del Anexo ${R.api}: una prueba por cada código de respuesta documentado, provocando la condición que lo produce (éxito, datos inválidos con el código que documente ese endpoint, 401 sin sesión, 403 sin permiso, 404 inexistente o ajeno, 409 conflicto de estado).` },
  { match: (t) => t.area === 'Recorrido principal', area: 'Recorrido principal', kind: 'Funcional', rule: `El recorrido del Anexo ${R.flow} completo, de punta a punta, con los datos de prueba de la especificación: el usuario obtiene el valor principal y los datos quedan guardados.` },
  { match: (t) => t.area.startsWith('Interfaz ·'), area: 'Interfaz por rol', kind: 'Funcional', rule: `Por cada pantalla del Anexo ${R.screens} con "Diferencias por rol": entrar con cada rol y comprobar que ve y puede hacer exactamente lo que indica esa línea.` },
];

/** Markdown del plan (Anexo F de la especificación). compact: cobertura por regla para lo derivado de otros anexos. */
function testPlanMarkdown(plan, { compact = false, onDelete, letter = 'F', refs, edgeCasesIn } = {}) {
  const DERIVED = derivedRules({ ...DEFAULT_REFS, ...(refs || {}) });
  if (!plan.unit.length && !plan.functional.length) return '_Sin decisiones aprobadas suficientes para derivar pruebas._';
  if (compact) {
    const all = [...plan.unit, ...plan.functional];
    const derived = (t) => DERIVED.some((d) => d.match(t));
    const rest = all.filter((t) => !derived(t));
    // Sin cantidades: la regla ya dice qué probar por cada elemento, y un total fijo queda desactualizado con cualquier cambio
    const coverage = DERIVED.filter((d) => all.some(d.match));
    const ruleText = (d) => (typeof d.rule === 'function' ? d.rule({ onDelete }) : d.rule);
    const split = (t) => String(t.scenario).match(/^([A-Z][A-Z0-9-]*\d[A-Z0-9-]*|[A-Z]+(?:-[A-Z]+)+) · ([\s\S]*)$/);
    const edgeAll = rest.filter((t) => t.area === 'Casos borde');
    const isOut = (t) => OUT_OF_SCOPE.test(split(t)?.[2] ?? t.scenario);
    const edge = edgeAll.filter((t) => !isOut(t));
    const edgeOut = edgeAll.filter(isOut);
    const other = rest.filter((t) => t.area !== 'Casos borde');
    const edgeRow = (t) => {
      const m = split(t);
      return `| ${m ? m[1] : '—'} | ${cell(m ? m[2] : t.scenario)} | ${cell(t.expected)} |`;
    };
    return [
      `Todo lo que está dentro del MVP debe quedar cubierto por pruebas **automatizadas** (las unitarias verifican lógica aislada; las funcionales recorren el caso completo, incluidos los errores). Lo marcado como diferido o fuera de esta entrega no se prueba. ${EVIDENCE_RULE}`,
      `### ${letter}.1 Reglas de cobertura`,
      coverage.length
        ? ['| Área | Tipo | Qué probar |', '|---|---|---|', ...coverage.map((d) => `| ${d.area} | ${d.kind} | ${cell(ruleText(d))} |`)].join('\n')
        : '_Sin contratos aprobados todavía._',
      ...(edgeCasesIn
        ? [`### ${letter}.2 Casos borde`, `Una prueba funcional por cada caso borde del Anexo ${edgeCasesIn} (${edge.length}), provocando la situación descrita y comprobando el comportamiento esperado.`]
        : [`### ${letter}.2 Casos borde (${edge.length})`, edge.length ? ['| Código | Escenario | Comportamiento esperado |', '|---|---|---|', ...edge.map(edgeRow)].join('\n') : '_Sin casos borde aprobados._']),
      ...(edgeOut.length && !edgeCasesIn
        ? [`**Fuera de esta entrega** (no se implementan ni se prueban):\n${edgeOut.map((t) => { const m = split(t); return `- **${m ? m[1] : '—'}** ${cell(String(m ? m[2] : t.scenario).replace(OUT_OF_SCOPE, '').replace(/^[^:]*:\s*/, ''))}`; }).join('\n')}`]
        : []),
      ...(other.length ? [`### ${letter}.3 Otras pruebas (${other.length})`, table(other)] : []),
    ].join('\n\n');
  }
  return [
    'Cada fila debe quedar cubierta por al menos una prueba **automatizada**. Las pruebas unitarias verifican una pieza aislada de lógica (sin interfaz ni red); las funcionales recorren un caso de uso completo, incluyendo los escenarios de error.',
    `### F.1 Pruebas unitarias (${plan.unit.length})`,
    plan.unit.length ? table(plan.unit) : '_No hay reglas, restricciones ni validaciones aprobadas todavía._',
    `### F.2 Pruebas funcionales (${plan.functional.length})`,
    plan.functional.length ? table(plan.functional) : '_No hay recorrido, casos borde ni endpoints aprobados todavía._',
  ].join('\n\n');
}

module.exports = { buildTestPlan, testPlanMarkdown, STATUS_SCENARIO, EVIDENCE_RULE };
