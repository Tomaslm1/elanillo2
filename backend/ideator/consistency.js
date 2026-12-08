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
const { str, arr, slug } = require('./util');

const STAGE_KEYS = STAGES.map((s) => s.key);
const MAX_ISSUES = 8;
// Correcciones por observación: todas las etapas que deben cambiar (p. ej. API + Frontend), máximo 2.
// Menos etapas = menos llamadas a la IA al aplicarlas (cada etapa con cambios es una llamada de 2-4 min).
const MAX_FIX_STAGES = 2;

const norm = (s) =>
  str(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/s$/, '');
// "Médico receptor o visitante con enlace" → ["medico receptor", "visitante con enlace"]
const roleParts = (r) => r.split(/\s+o\s+|\s*[,/]\s*|\s+y\s+/).map((x) => x.trim()).filter(Boolean);

/**
 * Avisos de roles (no bloquean).
 * Roles: los tipos de usuario definidos deben verse reflejados en pantallas/API.
 * La coincidencia es flexible ("Titular" ↔ "Titular del perfil", "colaborador" ↔ "Cuidador colaborador",
 * "Médico receptor o visitante con enlace" ↔ "Médico receptor") y se agrupa por rol, para no llenar
 * la revisión de avisos repetidos.
 */
function roleIssues(ctx) {
  const out = [];
  const add = (i) => out.push(i);
  const users = arr(ctx.PROBLEM?.targetUsers).map((u) => u.name);
  if (users.length && (ctx.FRONTEND || ctx.API)) {
    const userNorms = users.map(norm);
    const matchesUser = (role) => {
      const r = norm(role);
      if (!r) return true;
      return roleParts(r).some((part) => userNorms.some((u) => part === u || part.includes(u) || u.includes(part)));
    };
    const GENERIC = /admin|owner|dueno|miembro|member|editor|viewer|todo|all|invitado|visitante|public|usuario|autenticad|sesion/;

    if (ctx.FRONTEND) {
      const feRoles = [...new Set(ctx.FRONTEND.screens.flatMap((sc) => [...arr(sc.roles), ...arr(sc.roleVariants).map((v) => v.role)]).filter(Boolean))];
      if (feRoles.length) {
        users.forEach((u) => {
          const un = norm(u);
          const seen = feRoles.some((r) => roleParts(norm(r)).some((part) => part === un || part.includes(un) || un.includes(part)));
          if (!seen) add({ severity: 'warning', kind: 'role', stages: ['PROBLEM', 'FRONTEND'], message: `El usuario "${u}" no aparece en ninguna pantalla` });
        });
        feRoles.forEach((r) => {
          if (!matchesUser(r) && !GENERIC.test(norm(r))) {
            add({ severity: 'warning', kind: 'role', stages: ['PROBLEM', 'FRONTEND'], message: `Las pantallas usan el rol "${r}", que no es un usuario objetivo definido` });
          }
        });
      }
    }
    if (ctx.API) {
      const byRole = {};
      ctx.API.endpoints.forEach((e) =>
        arr(e.roles).forEach((r) => {
          if (!matchesUser(r) && !GENERIC.test(norm(r))) (byRole[r] = byRole[r] || []).push(`${e.method} ${e.path}`);
        })
      );
      Object.entries(byRole).forEach(([r, eps]) =>
        add({
          severity: 'warning',
          kind: 'role',
          stages: ['PROBLEM', 'API'],
          message: `${eps.length === 1 ? `"${eps[0]}" exige` : `${eps.length} endpoints (por ejemplo "${eps[0]}") exigen`} el rol "${r}", que no es un usuario objetivo definido`,
        })
      );
    }
  }
  return out;
}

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

  roleIssues(ctx).forEach(add);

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
function buildConsistencyMessages(project, approved, previous = [], { considered } = {}) {
  const data = STAGES.filter((s) => approved[s.key]).map((s) => `### ${s.title}\n${JSON.stringify(approved[s.key].data)}`).join('\n\n');
  const errorRule = project.brief
    ? `"error" (bloquea la generación de documentos) SOLO si hay una CONTRADICCIÓN REAL entre cosas ya escritas:
  (a) dos etapas aprobadas dicen cosas opuestas (la BD permite algo que la API o una regla prohíbe, o al revés);
  (b) lo aprobado dice lo CONTRARIO de una regla, caso de uso o caso borde EXPLÍCITO del documento base; cita la sección;
  (c) una etapa usa algo que NO EXISTE en la etapa de la que depende (una pantalla llama a un endpoint inexistente, un endpoint usa una tabla o rol inexistente).
Lo que FALTA no es error: una opción, botón, campo, caso o recorrido que todavía no está definido (aunque el documento base lo sugiera) es "warning". PRIORIZA como warning los VACÍOS QUE OBLIGARÍAN A QUIEN IMPLEMENTE A INVENTAR comportamiento observable (quién recibe qué aviso, qué pasa en tal estado, qué valores admite un campo, cómo obtiene el cliente un dato que necesita): su corrección debe ser una DECISIÓN concreta, porque si el equipo no la aplica igual queda en el documento final como decisión a implementar. También son "warning" los contratos que conviene precisar, las mejoras de diseño y los detalles que se resuelven al implementar. Ante la duda, "warning".`
    : `"error" (bloquea la generación de documentos) SOLO si hay una CONTRADICCIÓN REAL: dos etapas dicen cosas opuestas, o una etapa usa algo que NO EXISTE en la etapa de la que depende. Lo que falta o conviene mejorar es "warning".`;
  const prev = arr(previous).filter((i) => i && i.message);
  const followUp = Array.isArray(considered);
  const list = (items, withSeverity) => items.map((i, n) => `${n + 1}. ${withSeverity ? `[${i.severity === 'error' ? 'error' : 'warning'}] ` : ''}${i.message}`).join('\n');
  // Seguimiento: ya hubo una revisión completa. Para que el ciclo converja, solo se buscan contradicciones;
  // lo que el equipo ya consideró queda documentado y no se vuelve a pedir.
  const followUpBlock = followUp
    ? `\n\nREVISIÓN DE SEGUIMIENTO: ya hubo una revisión completa y el equipo decidió qué aplicar.${
        prev.length ? `\nCONTRADICCIONES ANTERIORES (verifica cada una contra lo aprobado actual; si sigue, repórtala de nuevo como "error", ajustando la corrección si hace falta):\n${list(prev)}` : ''
      }${
        considered.length
          ? `\nDECISIONES YA CONSIDERADAS (quedan documentadas como decisiones a implementar): NO las reportes de nuevo, ni reformuladas. Si lo aprobado ya resolvió alguna, pon su número en "resolved".\n${list(considered)}`
          : ''
      }\nEn esta revisión reporta SOLO contradicciones reales ("error"), incluidas las que hayan aparecido con los cambios recientes. NO agregues advertencias nuevas.`
    : '';
  const previousBlock = followUp
    ? followUpBlock
    : prev.length
    ? `\n\nREVISIÓN ANTERIOR (el equipo pudo haber aplicado correcciones desde entonces):\n${prev
        .map((i, n) => `${n + 1}. [${i.severity === 'error' ? 'error' : 'warning'}] ${i.message}`)
        .join('\n')}\nPRIMERO verifica cada una contra las decisiones aprobadas actuales: si se resolvió, NO la reportes; si sigue sin resolverse, repórtala de nuevo con la misma severidad (ajusta la corrección si hace falta). Después agrega observaciones nuevas solo si son importantes, aplicando el mismo criterio de severidad.`
    : '';
  return [
    {
      role: 'system',
      content: `Eres un revisor técnico. Compara las decisiones de todas las etapas de un proyecto y detecta CONTRADICCIONES entre ellas${project.brief ? ' y con el documento base del cliente' : ''} (ej: un rol definido en el problema que no existe en la BD/API/pantallas, una pantalla para una funcionalidad fuera del MVP, una entidad sin uso, una arquitectura que no soporta lo definido, reglas de negocio que no se reflejan en los datos).
ESCRIBE CORTO Y SIMPLE: el equipo lee esto en voz alta. "message": máximo 2 frases, sin códigos internos (nada de "BD18", "T01", "UI16"), explicado por lo que le pasa al usuario (ej.: "Si cambia la hora, Jorge podría recibir dos avisos por la misma toma y se descontaría el remedio dos veces"); al final, entre paréntesis, la sección del documento base si aplica.
Para CADA observación, recomienda cómo corregirla en "fixes": incluye TODAS las etapas que deben cambiar para que el problema quede resuelto de una vez (máximo ${MAX_FIX_STAGES}): si el servicio y la pantalla tienen que cambiar, incluye API y FRONTEND en la misma observación; no dejes la mitad para otra ronda. No incluyas etapas que ya cumplen. "change": 1 o 2 frases, una instrucción concreta (qué agregar, quitar o cambiar, con el nombre real de la tabla, endpoint o pantalla). Cuida que la corrección no cree una contradicción nueva (por ejemplo, un campo "siempre presente" que en algún caso no existe).
SEVERIDAD:
${errorRule}
Responde SOLO un JSON: {"issues":[{"severity":"error|warning","stages":["${STAGE_KEYS.join('|')}"],"message":"en español: qué no calza y por qué importa","fixes":[{"stage":"${STAGE_KEYS.join('|')}","change":"qué cambiar en esa etapa"}]}]${followUp ? ',"resolved":[números de las decisiones ya consideradas que lo aprobado resolvió]' : ''}}.
Máximo ${MAX_ISSUES} observaciones: primero los errores y luego solo las advertencias que de verdad importan; no reportes detalles menores. Si no hay problemas, {"issues":[]}.`,
    },
    {
      role: 'user',
      content: `Proyecto "${project.name}"${briefBlock(project)}\n\nDecisiones aprobadas:\n\n${data}${previousBlock}`,
    },
  ];
}

/**
 * Verificación de UNA etapa antes de aprobarla: solo contradicciones con las
 * etapas ya aprobadas y con el documento base. Se corrige ahí mismo, sin
 * reabrir nada; por eso es el lugar más barato para atraparlas. No produce
 * sugerencias, así que no puede abrir un ciclo de mejoras.
 */
const MAX_STAGE_ISSUES = 5;
function buildStageCheckMessages(project, stage, data, ctx = {}) {
  const approvedBlock = STAGES.filter((s) => ctx[s.key])
    .map((s) => `### ${s.title}\n${JSON.stringify(ctx[s.key])}`)
    .join('\n\n');
  return [
    {
      role: 'system',
      content: `Eres un revisor técnico. Compara la etapa "${stage.title}" (BORRADOR, todavía sin aprobar) con las etapas YA APROBADAS que la preceden${project.brief ? ' y con el documento base del cliente' : ''}.
Reporta SOLO CONTRADICCIONES REALES de este borrador:
  (a) dice lo opuesto a algo ya aprobado (otra regla, otro estado, otro destinatario, otro límite);
  (b) contradice una regla, caso de uso o caso borde EXPLÍCITO del documento base;
  (c) usa algo que NO EXISTE en una etapa aprobada de la que depende (tabla, columna, endpoint, rol, funcionalidad, código).
NO reportes vacíos, mejoras, detalles que se resuelven al implementar ni temas de etapas posteriores: eso no es una contradicción. La corrección va SIEMPRE en esta etapa (lo aprobado no se toca).
ESCRIBE CORTO: "message" en máximo 2 frases, explicado por lo que le pasa al usuario; "change" en 1 frase concreta con el nombre real del elemento a cambiar. Máximo ${MAX_STAGE_ISSUES}.
Responde SOLO un JSON: {"issues":[{"message":"...","change":"..."}]}. Si no hay contradicciones, {"issues":[]}.`,
    },
    {
      role: 'user',
      content: `Proyecto "${project.name}"${briefBlock(project)}\n\nEtapas aprobadas:\n\n${approvedBlock || '(ninguna)'}\n\nEtapa a verificar — ${stage.title} (borrador):\n${JSON.stringify(data)}`,
    },
  ];
}

function normalizeStageCheck(parsed) {
  return arr(parsed?.issues)
    .map((i) => ({ message: str(i?.message, 600), change: str(i?.change, 600) }))
    .filter((i) => i.message)
    .slice(0, MAX_STAGE_ISSUES);
}

/** Ítems bloqueantes del checklist para las contradicciones de la verificación (reemplazan a los de la verificación anterior). */
const STAGE_CHECK_PREFIX = 'Contradicción con lo aprobado:';
function stageCheckItems(issues) {
  return issues.map((i) => {
    const full = `${STAGE_CHECK_PREFIX} ${i.message}${i.change ? ` Cómo: ${i.change}` : ''}`;
    const label = full.length > 300 ? `${full.slice(0, 299)}…` : full;
    return { id: `ai:${slug(label).slice(0, 80)}`, label, type: 'blocking', status: 'pending', source: 'ai' };
  });
}

/**
 * Resultado de una revisión de seguimiento: las contradicciones nuevas o que
 * siguen, más las decisiones ya consideradas que no se aplicaron ni quedaron
 * resueltas. Las advertencias nuevas se descartan: así el ciclo solo puede
 * achicarse.
 */
function mergeFollowUp(parsed, considered = []) {
  const resolved = new Set(arr(parsed?.resolved).map(Number));
  const errors = normalizeIssues(parsed).filter((i) => i.severity === 'error');
  return [...errors, ...considered.filter((_, n) => !resolved.has(n + 1))];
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
        .map((f) => ({ stage: stageKey(f?.stage), change: str(f?.change, 1500) }))
        .filter((f) => f.stage && f.change)
        .sort((a, b) => STAGE_KEYS.indexOf(a.stage) - STAGE_KEYS.indexOf(b.stage))
        .slice(0, MAX_FIX_STAGES);
      const stages = [...new Set([...arr(i.stages).map(stageKey).filter(Boolean), ...fixes.map((f) => f.stage)])].sort(
        (a, b) => STAGE_KEYS.indexOf(a) - STAGE_KEYS.indexOf(b)
      );
      return { severity: i.severity === 'error' ? 'error' : 'warning', stages, message: str(i.message, 1500), fixes };
    })
    .filter((i) => i.message)
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))
    .slice(0, MAX_ISSUES);
}

module.exports = {
  deterministicIssues,
  versionsKey,
  buildConsistencyMessages,
  normalizeIssues,
  mergeFollowUp,
  buildStageCheckMessages,
  normalizeStageCheck,
  stageCheckItems,
  STAGE_CHECK_PREFIX,
  roleIssues,
};
