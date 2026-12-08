import { get, post } from './api';

/**
 * Aplica las correcciones recomendadas por la revisión de consistencia,
 * reutilizando el flujo normal de Ideator (nada se aprueba a ciegas):
 *  1. Reabre la primera etapa afectada (la reapertura es en cascada).
 *  2. Recorre las etapas en orden: si la etapa tiene correcciones, se las
 *     pide a la IA en el chat de esa etapa (queda registro en la conversación).
 *  3. Si la etapa queda sin bloqueantes, la aprueba; si no, se detiene para
 *     que el equipo la revise.
 *  4. Vuelve a validar la consistencia (seguimiento: solo contradicciones).
 */
export const STAGE_ORDER = ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE'];
const MAX_MESSAGE = 3800;

/** Agrupa las correcciones de las observaciones elegidas por etapa. */
export function planFixes(issues) {
  const byStage = {};
  issues.forEach((issue) =>
    (issue.fixes || []).forEach((f) => {
      (byStage[f.stage] ||= []).push({ change: f.change, reason: issue.message });
    })
  );
  const first = STAGE_ORDER.find((k) => byStage[k]);
  return { byStage, first, stages: first ? STAGE_ORDER.slice(STAGE_ORDER.indexOf(first)) : [] };
}

/** Arma los mensajes para la IA, sin pasar el límite de 4.000 caracteres por mensaje. */
function messagesFor(fixes) {
  const header = 'Corrección desde la revisión final: cambia SOLO lo que se nombra abajo; todo lo demás queda idéntico (mismos textos, ids y elementos):';
  const parts = fixes.map((f, i) => `${i + 1}. ${f.change}\n   Motivo: ${f.reason}`);
  const out = [];
  let current = header;
  parts.forEach((p) => {
    const piece = p.length > MAX_MESSAGE - header.length - 2 ? p.slice(0, MAX_MESSAGE - header.length - 3) + '…' : p;
    if (current.length + piece.length + 2 > MAX_MESSAGE) {
      out.push(current);
      current = header;
    }
    current += `\n\n${piece}`;
  });
  out.push(current);
  return out;
}

const blockingOf = (state) => (state.checklist || []).filter((i) => i.type === 'blocking' && i.status !== 'resolved');

/**
 * @param {string} projectId
 * @param {Array} issues  observaciones elegidas (con `fixes`)
 * @param {(step: {stage?: string, text: string, status: 'running'|'done'|'error'}) => void} onStep
 * @returns {Promise<{ok: boolean, stoppedAt?: string, review?: object}>}
 */
export async function applyFixes(projectId, issues, onStep) {
  const { byStage, first, stages } = planFixes(issues);
  if (!first) return { ok: false };
  const base = `/projects/${projectId}`;

  onStep({ stage: first, text: 'Reabriendo etapas', status: 'running' });
  const overview = await get(`${base}/stages`);
  const approved = new Set(overview.stages.filter((s) => s.status === 'APPROVED').map((s) => s.key));
  if (approved.has(first)) await post(`${base}/stages/${first}/reopen`);
  onStep({ stage: first, text: 'Reabriendo etapas', status: 'done' });

  for (const key of stages) {
    const fixes = byStage[key];
    if (fixes) {
      const msgs = messagesFor(fixes);
      for (let i = 0; i < msgs.length; i++) {
        const text = `Pidiendo a la IA la corrección${msgs.length > 1 ? ` (${i + 1}/${msgs.length})` : ''}`;
        onStep({ stage: key, text, status: 'running' });
        // source 'review': el servidor conserva lo que la corrección no nombra (backend/ideator/patch.js)
        await post(`${base}/stages/${key}/messages`, { content: msgs[i], source: 'review' });
        onStep({ stage: key, text, status: 'done' });
      }
    }

    const { state } = await get(`${base}/stages/${key}`);
    if (state.status === 'APPROVED') continue;
    const blocking = blockingOf(state);
    if (blocking.length) {
      onStep({ stage: key, text: `Quedaron ${blocking.length} pendiente(s) bloqueante(s): revisa la etapa y apruébala`, status: 'error' });
      return { ok: false, stoppedAt: key };
    }
    // La misma verificación que al aprobar a mano: una corrección no puede dejar contradicciones nuevas con lo anterior
    onStep({ stage: key, text: 'Verificando contradicciones con lo aprobado', status: 'running' });
    const check = await post(`${base}/stages/${key}/verify`);
    if (check.issues?.length) {
      onStep({ stage: key, text: `La corrección dejó ${check.issues.length} contradicción(es) con lo aprobado: revisa la etapa`, status: 'error' });
      return { ok: false, stoppedAt: key };
    }
    onStep({ stage: key, text: 'Verificando contradicciones con lo aprobado', status: 'done' });
    onStep({ stage: key, text: 'Aprobando', status: 'running' });
    await post(`${base}/stages/${key}/approve`);
    onStep({ stage: key, text: 'Aprobada', status: 'done' });
  }

  onStep({ text: 'Validando la consistencia de nuevo', status: 'running' });
  // Las sugerencias aplicadas dejan de ser decisiones pendientes; la revalidación solo busca contradicciones
  const review = await post(`${base}/review/consistency`, { applied: issues.map((i) => i.message) });
  onStep({ text: 'Validando la consistencia de nuevo', status: 'done' });
  return { ok: true, review };
}
