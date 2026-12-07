/**
 * Acceso a datos del Ideator (estado de etapas, versiones aprobadas,
 * bloqueo optimista). Las rutas usan estas funciones; la lógica de cada
 * etapa vive en ideator/stages/*.js y la de la IA en ideator/engine.js.
 */
const prisma = require('../lib/prisma');
const { STAGES, STAGE_KEYS, getStage, previousKeys } = require('./stages');
const engine = require('./engine');

class ConflictError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'ConflictError';
    this.extra = extra;
  }
}

/** Última versión APROBADA de cada etapa: { PROBLEM: {...}, MVP: {...} } */
async function approvedData(projectId) {
  const versions = await prisma.stageVersion.findMany({ where: { projectId }, orderBy: { number: 'desc' } });
  const out = {};
  versions.forEach((v) => {
    if (!out[v.stage]) out[v.stage] = { ...v, data: getStage(v.stage).normalize(v.data) };
  });
  return out;
}

/** Contexto para una etapa: datos aprobados de las etapas ANTERIORES. */
async function contextFor(projectId, stageKey, approved) {
  const all = approved || (await approvedData(projectId));
  const ctx = {};
  previousKeys(stageKey).forEach((k) => {
    if (all[k]) ctx[k] = all[k].data;
  });
  return ctx;
}

/** Estado vigente de la etapa (o uno vacío si todavía no existe). */
async function loadState(projectId, stageKey) {
  const stage = getStage(stageKey);
  const row = await prisma.stageState.findUnique({ where: { projectId_stage: { projectId, stage: stageKey } } });
  if (row) return { ...row, data: stage.normalize(row.data), exists: true };
  return {
    projectId,
    stage: stageKey,
    data: stage.empty(),
    checklist: [],
    status: 'DRAFT',
    version: 0,
    exists: false,
  };
}

/**
 * Resumen de todas las etapas: estado, bloqueo (la anterior no está
 * aprobada) y "desactualizada" (una etapa anterior se reabrió o se aprobó
 * de nuevo después de que esta se aprobó).
 */
async function overview(projectId) {
  const [states, approved, counts] = await Promise.all([
    prisma.stageState.findMany({ where: { projectId } }),
    approvedData(projectId),
    prisma.stageMessage.groupBy({ by: ['stage'], where: { projectId }, _count: { _all: true } }),
  ]);

  let prevApproved = true;
  let prevApprovedAt = null;
  const ctx = {};
  return STAGES.map((s) => {
    const st = states.find((x) => x.stage === s.key);
    const status = st?.status || 'DRAFT';
    const approvedAt = st?.approvedAt || null;
    const locked = !prevApproved;
    const outdated = status === 'APPROVED' && (!prevApproved || (prevApprovedAt && approvedAt && prevApprovedAt > approvedAt));
    // Aprobada pero hoy con bloqueantes: se aprobó antes de un cambio en las
    // reglas o en una etapa anterior. Hay que reabrirla y completarla.
    const reviewItems =
      status === 'APPROVED' && approved[s.key] ? s.rules(approved[s.key].data, ctx).filter((i) => i.type === 'blocking') : [];
    if (approved[s.key]) ctx[s.key] = approved[s.key].data;
    const item = {
      key: s.key,
      title: s.title,
      description: s.description,
      status,
      version: st?.version || 0,
      approvedAt,
      approvedVersion: approved[s.key]?.number || null,
      locked,
      outdated: Boolean(outdated),
      needsReview: reviewItems.length > 0,
      reviewItems: reviewItems.map((i) => i.label),
      progress: engine.progress(st?.checklist || []),
      messageCount: counts.find((c) => c.stage === s.key)?._count._all || 0,
    };
    prevApproved = prevApproved && status === 'APPROVED';
    prevApprovedAt = approvedAt;
    return item;
  });
}

async function assertUnlocked(projectId, stageKey) {
  const ov = await overview(projectId);
  const info = ov.find((s) => s.key === stageKey);
  if (info.locked) {
    const prev = ov[STAGE_KEYS.indexOf(stageKey) - 1];
    throw new ConflictError(`Primero hay que aprobar la etapa "${prev.title}"`, { code: 'STAGE_LOCKED' });
  }
  return info;
}

/**
 * Guarda el estado con bloqueo optimista: `expectedVersion` es la versión
 * que vio quien edita. Si alguien guardó entremedio → ConflictError (409),
 * nunca se sobrescribe en silencio.
 */
async function saveState(projectId, stageKey, { data, aiItems, expectedVersion, userId, keepAi = true, selection, fromAI = false }) {
  const stage = getStage(stageKey);
  const current = await loadState(projectId, stageKey);

  if (current.status === 'APPROVED') {
    throw new ConflictError('La etapa está aprobada y su versión es inmutable. Reábrela para editarla.', { code: 'STAGE_APPROVED' });
  }
  if (expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== current.version) {
    throw new ConflictError('Otro colaborador modificó esta etapa mientras editabas. Recarga para ver los cambios.', {
      code: 'VERSION_CONFLICT',
      currentVersion: current.version,
    });
  }

  // En Arquitectura la selección/confirmación solo cambia vía `selection`
  // (acción explícita del usuario); la IA o una edición no la pueden alterar.
  // Si la IA regenera la etapa y omite los supuestos, se conservan los que
  // ya existían (los supuestos solo se borran de forma explícita).
  let input = data && data.assumptions === undefined ? { ...data, assumptions: current.data.assumptions } : data;
  // La IA nunca borra ni "desconfirma" lo que decidió una persona del equipo.
  if (fromAI && input && Array.isArray(input.assumptions)) input = { ...input, assumptions: protectTeamAssumptions(current.data.assumptions, input.assumptions) };
  const normalized =
    stageKey === 'ARCHITECTURE' ? stage.normalize(input, selection || current.data) : stage.normalize(input);
  const ctx = await contextFor(projectId, stageKey);
  const ai = aiItems ? engine.normalizeAiItems(aiItems, current.checklist) : keepAi ? (current.checklist || []).filter((i) => i.source === 'ai') : [];
  const checklist = engine.buildChecklist(stage, normalized, ctx, ai);

  if (!current.exists) {
    try {
      return await prisma.stageState.create({
        data: { projectId, stage: stageKey, data: normalized, checklist, version: 1, updatedById: userId },
      });
    } catch (err) {
      if (err.code === 'P2002') throw new ConflictError('Otro colaborador creó esta etapa al mismo tiempo. Recarga.', { code: 'VERSION_CONFLICT' });
      throw err;
    }
  }

  const res = await prisma.stageState.updateMany({
    where: { id: current.id, version: current.version, status: 'DRAFT' },
    data: { data: normalized, checklist, version: { increment: 1 }, updatedById: userId },
  });
  if (res.count === 0) {
    throw new ConflictError('Otro colaborador modificó esta etapa mientras editabas. Recarga para ver los cambios.', { code: 'VERSION_CONFLICT' });
  }
  return prisma.stageState.findUnique({ where: { id: current.id } });
}

/**
 * Combina los supuestos que devuelve la IA con los actuales: se mantienen
 * los agregados por el equipo (source 'user') aunque la IA los omita, y un
 * supuesto ya confirmado sigue confirmado.
 */
function protectTeamAssumptions(current = [], incoming = []) {
  const byId = Object.fromEntries((current || []).map((a) => [a.id, a]));
  const merged = incoming.map((a) => {
    const prev = byId[a?.id];
    if (!prev) return a;
    if (prev.source === 'user') return prev;
    return prev.confirmed ? { ...a, confirmed: true } : a;
  });
  const ids = new Set(merged.map((a) => a?.id));
  (current || []).filter((a) => a.source === 'user' && !ids.has(a.id)).forEach((a) => merged.push(a));
  return merged;
}

/** Recalcula el checklist (ej: cuando cambió una etapa anterior). No cambia la versión. */
async function refreshChecklist(projectId, stageKey) {
  const current = await loadState(projectId, stageKey);
  if (!current.exists) return current;
  const ctx = await contextFor(projectId, stageKey);
  const checklist = engine.buildChecklist(getStage(stageKey), current.data, ctx, current.checklist.filter((i) => i.source === 'ai'));
  return { ...current, checklist };
}

module.exports = { ConflictError, protectTeamAssumptions, approvedData, contextFor, loadState, overview, assertUnlocked, saveState, refreshChecklist };
