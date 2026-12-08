/**
 * Validación de consistencia entre etapas (EPIC 8, Sprint 10).
 *
 * Dos capas:
 *  1. Reglas determinísticas (este archivo): vuelve a correr las reglas de
 *     cada etapa contra las versiones APROBADAS vigentes de las anteriores
 *     (por si una etapa previa se reabrió y cambió) + chequeos cruzados.
 *  2. Revisión de la IA (ruta /review/consistency): busca contradicciones
 *     semánticas que las reglas no ven.
 */
const { STAGES } = require('./stages');
const { pendingBlocking, briefBlock } = require('./engine');
const { str, arr } = require('./util');

const STAGE_KEYS = STAGES.map((s) => s.key);
const MAX_ISSUES = 6;
// Correcciones por observación: la etapa donde nace el problema y, solo si es imprescindible, una más.
// Menos etapas = menos llamadas a la IA al aplicarlas (cada etapa con cambios es una llamada de 2-4 min).
const MAX_FIX_STAGES = 2;

const norm = (s) =>
  str(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/s$/, '');

/**
 * @param {Array} overview  resultado de service.overview()
 * @param {Object} approved resultado de service.approvedData() (por etapa)
 * @param {Object} states   { STAGE: stageState } estados vigentes
 * @returns {Array<{severity:'error'|'warning', kind:string, stages:string[], message:string}>}
 *
 * kind:
 *  - not_approved: la etapa no está aprobada
 *  - outdated:     una etapa anterior cambió después de aprobarla
 *  - needs_review: está aprobada, pero su versión aprobada hoy tiene
 *                  bloqueantes (se aprobó antes de un cambio en las reglas o
 *                  en una etapa anterior) → hay que reabrirla y completarla
 *  - pending:      bloqueante sin resolver en una etapa en curso
 *  - role:         sugerencia sobre roles entre etapas (no bloquea)
 */
function deterministicIssues(overview, approved, states) {
  const issues = [];
  const seen = new Set();
  const add = (issue) => {
    const key = `${issue.stages.join(',')}|${issue.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push(issue);
  };

  // Bloqueantes de las versiones APROBADAS vigentes (reglas actuales, con el
  // contexto de las demás versiones aprobadas)
  const ctx = {};
  const approvedBlocking = {};
  STAGES.forEach((stage) => {
    const a = approved[stage.key];
    if (a) {
      approvedBlocking[stage.key] = stage.rules(a.data, ctx).filter((i) => i.type === 'blocking');
      ctx[stage.key] = a.data;
    }
  });

  overview.forEach((s) => {
    if (s.status !== 'APPROVED') {
      add({ severity: 'error', kind: 'not_approved', stages: [s.key], message: `"${s.title}" no está aprobada` });
      // Si está en curso, sus bloqueantes se ven en "Estado por etapa"
      const st = states[s.key];
      if (st) pendingBlocking(st.checklist).forEach((i) => add({ severity: 'error', kind: 'pending', stages: [s.key], message: i.label }));
      return;
    }
    if (s.outdated) {
      add({ severity: 'error', kind: 'outdated', stages: [s.key], message: `"${s.title}" quedó desactualizada: una etapa anterior cambió después de aprobarla` });
    }
    (approvedBlocking[s.key] || []).forEach((i) => add({ severity: 'error', kind: 'needs_review', stages: [s.key], message: i.label }));
  });

  // Roles: los tipos de usuario definidos deben verse reflejados en pantallas/API
  const users = arr(ctx.PROBLEM?.targetUsers).map((u) => u.name);
  const userSet = new Set(users.map(norm));
  if (ctx.FRONTEND && users.length) {
    const feRoles = new Set(ctx.FRONTEND.screens.flatMap((s) => [...s.roles, ...s.roleVariants.map((v) => v.role)]).map(norm));
    users.forEach((u) => {
      if (feRoles.size && !feRoles.has(norm(u))) {
        add({ severity: 'warning', kind: 'role', stages: ['PROBLEM', 'FRONTEND'], message: `El usuario "${u}" no aparece en ninguna pantalla` });
      }
    });
    [...feRoles].forEach((r) => {
      if (r && !userSet.has(r) && !/admin|todos|all|invitado|visitante|public/.test(r)) {
        add({ severity: 'warning', kind: 'role', stages: ['PROBLEM', 'FRONTEND'], message: `Las pantallas usan el rol "${r}", que no es un usuario objetivo definido` });
      }
    });
  }
  if (ctx.API && users.length) {
    ctx.API.endpoints.forEach((e) =>
      e.roles.forEach((r) => {
        if (!userSet.has(norm(r)) && !/admin|owner|dueno|miembro|member|editor|viewer/.test(norm(r))) {
          add({ severity: 'warning', kind: 'role', stages: ['PROBLEM', 'API'], message: `"${e.method} ${e.path}" exige el rol "${r}", que no es un usuario objetivo definido` });
        }
      })
    );
  }

  return issues;
}

/** Clave que identifica el conjunto de versiones aprobadas (para saber si una revisión de IA sigue vigente). */
function versionsKey(approved) {
  return STAGES.map((s) => `${s.key}:${approved[s.key]?.number || 0}`).join('|');
}

/**
 * Prompt de la revisión de consistencia.
 * - "error" (bloquea los documentos) solo cuando algo NO SE PUEDE CUMPLIR:
 *   un requisito del documento base, o una referencia a algo inexistente.
 *   Lo demás es "warning": se muestra con su corrección, pero no bloquea.
 * - `previous`: observaciones de la revisión anterior. La IA primero verifica
 *   si se resolvieron, para que el ciclo revisar → corregir converja.
 */
function buildConsistencyMessages(project, approved, previous = []) {
  const data = STAGES.filter((s) => approved[s.key]).map((s) => `### ${s.title}\n${JSON.stringify(approved[s.key].data)}`).join('\n\n');
  const errorRule = project.brief
    ? `"error" (bloquea la generación de documentos) SOLO en dos casos:
  (a) un caso de uso, escenario, regla, caso borde o criterio de aceptación EXPLÍCITO del documento base no se puede cumplir con lo aprobado; cita la sección del documento base;
  (b) una etapa usa algo que NO EXISTE en la etapa de la que depende (una pantalla llama a un endpoint inexistente, un endpoint usa una tabla o rol inexistente, una funcionalidad del MVP no tiene ningún endpoint ni pantalla).
Todo lo demás es "warning": datos que conviene agregar a una respuesta, contratos que conviene precisar, mejoras de diseño o detalles que se resuelven al implementar.`
    : `"error" (bloquea la generación de documentos) SOLO cuando el producto no se puede construir como está definido: una etapa usa algo que NO EXISTE en la etapa de la que depende, o una funcionalidad del MVP no tiene cómo realizarse. Todo lo demás es "warning".`;
  const prev = arr(previous).filter((i) => i && i.message);
  const previousBlock = prev.length
    ? `\n\nREVISIÓN ANTERIOR (el equipo pudo haber aplicado correcciones desde entonces):\n${prev
        .map((i, n) => `${n + 1}. [${i.severity === 'error' ? 'error' : 'warning'}] ${i.message}`)
        .join('\n')}\nPRIMERO verifica cada una contra las decisiones aprobadas actuales: si se resolvió, NO la reportes; si sigue sin resolverse, repórtala de nuevo con la misma severidad (ajusta la corrección si hace falta). Después agrega observaciones nuevas solo si son importantes, aplicando el mismo criterio de severidad.`
    : '';
  return [
    {
      role: 'system',
      content: `Eres un revisor técnico. Compara las decisiones de todas las etapas de un proyecto y detecta CONTRADICCIONES entre ellas${project.brief ? ' y con el documento base del cliente' : ''} (ej: un rol definido en el problema que no existe en la BD/API/pantallas, una pantalla para una funcionalidad fuera del MVP, una entidad sin uso, una arquitectura que no soporta lo definido, reglas de negocio que no se reflejan en los datos).
ESCRIBE CORTO Y SIMPLE: el equipo lee esto en voz alta. "message": máximo 2 frases, sin códigos internos (nada de "BD18", "T01", "UI16"), explicado por lo que le pasa al usuario (ej.: "Si cambia la hora, Jorge podría recibir dos avisos por la misma toma y se descontaría el remedio dos veces"); al final, entre paréntesis, la sección del documento base si aplica.
Para CADA observación, recomienda cómo corregirla en "fixes": corrige SOLO en la etapa donde nace el problema (la más temprana que está mal); agrega una segunda etapa únicamente si sin ella la corrección no se puede cumplir (máximo ${MAX_FIX_STAGES}). Las etapas posteriores se vuelven a aprobar y heredan el cambio, no hace falta repetirlo en cada una. "change": 1 o 2 frases, una instrucción concreta (qué agregar, quitar o cambiar, con el nombre real de la tabla, endpoint o pantalla). Cuida que la corrección no cree una contradicción nueva (por ejemplo, un campo "siempre presente" que en algún caso no existe).
SEVERIDAD:
${errorRule}
Responde SOLO un JSON: {"issues":[{"severity":"error|warning","stages":["${STAGE_KEYS.join('|')}"],"message":"en español: qué no calza y por qué importa","fixes":[{"stage":"${STAGE_KEYS.join('|')}","change":"qué cambiar en esa etapa"}]}]}.
Máximo ${MAX_ISSUES} observaciones: primero los errores y luego solo las advertencias que de verdad importan; no reportes detalles menores. Si no hay problemas, {"issues":[]}.`,
    },
    {
      role: 'user',
      content: `Proyecto "${project.name}"${briefBlock(project)}\n\nDecisiones aprobadas:\n\n${data}${previousBlock}`,
    },
  ];
}

/**
 * Normaliza la respuesta de la IA: severidad válida, etapas existentes y
 * correcciones recomendadas por etapa (ordenadas según el recorrido).
 */
function normalizeIssues(parsed) {
  const stageKey = (s) => {
    const k = String(s || '').toUpperCase();
    return STAGE_KEYS.includes(k) ? k : null;
  };
  return arr(parsed?.issues)
    .map((i) => {
      const fixes = arr(i.fixes)
        .map((f) => ({ stage: stageKey(f?.stage), change: str(f?.change, 600) }))
        .filter((f) => f.stage && f.change)
        .sort((a, b) => STAGE_KEYS.indexOf(a.stage) - STAGE_KEYS.indexOf(b.stage))
        .slice(0, MAX_FIX_STAGES);
      const stages = [...new Set([...arr(i.stages).map(stageKey).filter(Boolean), ...fixes.map((f) => f.stage)])].sort(
        (a, b) => STAGE_KEYS.indexOf(a) - STAGE_KEYS.indexOf(b)
      );
      return { severity: i.severity === 'error' ? 'error' : 'warning', stages, message: str(i.message, 500), fixes };
    })
    .filter((i) => i.message)
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))
    .slice(0, MAX_ISSUES);
}

module.exports = { deterministicIssues, versionsKey, buildConsistencyMessages, normalizeIssues };
