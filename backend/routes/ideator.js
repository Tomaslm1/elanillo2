const { asyncRouter } = require('../lib/asyncRouter');
const prisma = require('../lib/prisma');
const { authenticate } = require('../middleware/auth');
const { requireProjectRole } = require('../middleware/projectAuthorize');
const { logActivity } = require('../lib/activity');
const ai = require('../services/ai');
const engine = require('../ideator/engine');
const service = require('../ideator/service');
const { STAGES, getStage } = require('../ideator/stages');
const { SCENARIOS } = require('../ideator/architectureScenarios');
const { erDiagram, navigationMap } = require('../ideator/diagrams');
const consistency = require('../ideator/consistency');
const patch = require('../ideator/patch');
const documents = require('../ideator/documents');
const { buildTestPlan, testPlanMarkdown } = require('../ideator/testPlan');

/**
 * Ideator — motor conversacional por etapas (EPICs 3-8).
 * Todas las rutas son /api/projects/:projectId/... y pasan por
 * requireProjectRole: leer = OWNER/EDITOR/VIEWER; editar/usar IA =
 * OWNER/EDITOR; aprobar/reabrir/generar documentos finales = OWNER.
 */
const router = asyncRouter();
router.use(authenticate);

const MAX_MESSAGE_LENGTH = 4000;
const MAX_HISTORY = 40;
const canRead = requireProjectRole('OWNER', 'EDITOR', 'VIEWER');
const canWrite = requireProjectRole('OWNER', 'EDITOR');
const ownerOnly = requireProjectRole('OWNER');
const base = '/projects/:projectId';

function loadStage(req, res, next) {
  const stage = getStage(req.params.stage);
  if (!stage) return res.status(400).json({ error: 'Etapa inválida' });
  req.stage = stage;
  return next();
}

/** Respuestas de error comunes (IA y conflictos de edición). */
function handleKnownError(err, res) {
  if (err instanceof ai.AIError) return res.status(err.status).json({ error: err.message });
  if (err instanceof service.ConflictError) return res.status(409).json({ error: err.message, ...err.extra });
  throw err;
}

function publicStage(s) {
  return { key: s.key, title: s.title, description: s.description, greeting: s.greeting, generatable: Boolean(s.generatable) };
}

function stateView(stage, state) {
  const view = {
    data: state.data,
    checklist: state.checklist,
    status: state.status,
    version: state.version,
    approvedAt: state.approvedAt || null,
    updatedAt: state.updatedAt || null,
    progress: engine.progress(state.checklist),
  };
  if (stage.key === 'DATABASE') view.diagram = erDiagram(state.data);
  if (stage.key === 'FRONTEND') view.diagram = navigationMap(state.data);
  return view;
}

async function touchProject(projectId) {
  await prisma.project.update({ where: { id: projectId }, data: { updatedAt: new Date() } }).catch(() => null);
}

// ─── Lectura ────────────────────────────────────────────────────────────────

router.get('/ideator/stages', (req, res) =>
  res.json({ stages: STAGES.map(publicStage), scenarios: SCENARIOS, edgeCategories: getStage('MVP').EDGE_CATEGORIES })
);

router.get(`${base}/stages`, canRead, async (req, res) => {
  return res.json({ aiConfigured: ai.isConfigured(), stages: await service.overview(req.params.projectId) });
});

router.get(`${base}/stages/:stage`, canRead, loadStage, async (req, res) => {
  const { projectId } = req.params;
  const [state, messages, ov, versions] = await Promise.all([
    service.refreshChecklist(projectId, req.stage.key),
    prisma.stageMessage.findMany({
      where: { projectId, stage: req.stage.key },
      orderBy: { createdAt: 'asc' },
      include: { author: { select: { id: true, name: true } } },
    }),
    service.overview(projectId),
    prisma.stageVersion.findMany({
      where: { projectId, stage: req.stage.key },
      orderBy: { number: 'desc' },
      select: { number: true, createdAt: true, approvedById: true },
    }),
  ]);
  const info = ov.find((s) => s.key === req.stage.key);

  return res.json({
    stage: publicStage(req.stage),
    state: stateView(req.stage, state),
    locked: info.locked,
    outdated: info.outdated,
    needsReview: info.needsReview,
    reviewItems: info.reviewItems,
    messages,
    versions,
    myRole: req.projectMembership.role,
    ...(req.stage.key === 'ARCHITECTURE' ? { scenarios: SCENARIOS } : {}),
  });
});

// ─── Conversación con la IA ─────────────────────────────────────────────────

async function runAI(req, buildMessages) {
  const { projectId } = req.params;
  await service.assertUnlocked(projectId, req.stage.key);
  const [project, state, ctx, history] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId } }),
    service.loadState(projectId, req.stage.key),
    service.contextFor(projectId, req.stage.key),
    prisma.stageMessage.findMany({ where: { projectId, stage: req.stage.key }, orderBy: { createdAt: 'asc' } }),
  ]);
  if (state.status === 'APPROVED') {
    throw new service.ConflictError('La etapa está aprobada y su versión es inmutable. Reábrela para seguir editando.', { code: 'STAGE_APPROVED' });
  }
  // Si el cliente mandó la versión que estaba viendo y ya cambió, avisar antes de gastar IA
  if (req.body?.version !== undefined && Number(req.body.version) !== state.version) {
    throw new service.ConflictError('Otro colaborador actualizó esta etapa. Recarga para ver los cambios.', {
      code: 'VERSION_CONFLICT',
      currentVersion: state.version,
    });
  }
  const raw = await ai.chat(buildMessages({ project, stage: req.stage, data: state.data, checklist: state.checklist, ctx, history: history.slice(-MAX_HISTORY) }), {
    json: true,
    maxTokens: ai.maxOutputTokens(),
  });
  const parsed = engine.parseJsonReply(raw);
  return { state, parsed, raw };
}

router.post(`${base}/stages/:stage/messages`, canWrite, loadStage, async (req, res) => {
  const { projectId } = req.params;
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) return res.status(400).json({ error: 'El mensaje está vacío' });
  if (content.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `El mensaje es muy largo (máximo ${MAX_MESSAGE_LENGTH} caracteres)` });
  }

  let result;
  try {
    result = await runAI(req, (args) =>
      engine.buildChatMessages({ ...args, history: [...args.history, { role: 'USER', content }] })
    );
  } catch (err) {
    return handleKnownError(err, res);
  }
  const { state, parsed, raw } = result;
  let reply = (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) || (parsed ? 'Listo, actualicé la etapa.' : raw);

  // Corrección desde la revisión final: solo cambia lo que la corrección nombra (ver ideator/patch.js)
  if (req.body?.source === 'review' && parsed?.data) {
    const { data, kept } = patch.keepUnmentioned(req.stage.key, state.data, parsed.data, content);
    parsed.data = data;
    if (kept.length) reply += `\n\n(Se conservaron tal como estaban ${kept.join(', ')}: la corrección no los nombraba.)`;
  }

  // Primero se guarda el estado (con bloqueo optimista) y solo si resulta se
  // guardan los mensajes: así no quedan mensajes "huérfanos" ni se pisa a nadie.
  let newState = state;
  if (parsed && (parsed.data || parsed.checklist)) {
    try {
      newState = await service.saveState(projectId, req.stage.key, {
        data: parsed.data || state.data,
        aiItems: Array.isArray(parsed.checklist) ? parsed.checklist : undefined,
        expectedVersion: state.version,
        userId: req.user.sub,
        fromAI: true,
      });
    } catch (err) {
      return handleKnownError(err, res);
    }
  }

  const now = Date.now();
  const [userMessage, assistantMessage] = await prisma.$transaction([
    prisma.stageMessage.create({
      data: { projectId, stage: req.stage.key, role: 'USER', content, authorId: req.user.sub, createdAt: new Date(now) },
      include: { author: { select: { id: true, name: true } } },
    }),
    prisma.stageMessage.create({
      data: { projectId, stage: req.stage.key, role: 'ASSISTANT', content: reply, createdAt: new Date(now + 1) },
    }),
  ]);
  await touchProject(projectId);
  if (newState !== state) logActivity(projectId, req.user.sub, 'stage.updated', { stage: req.stage.key, via: 'chat', version: newState.version });

  return res.status(201).json({
    userMessage,
    assistantMessage,
    state: stateView(req.stage, { ...newState, data: req.stage.normalize(newState.data) }),
  });
});

// Editar una respuesta previa (solo el autor, y mientras la etapa no esté aprobada)
router.patch(`${base}/stages/:stage/messages/:messageId`, canWrite, loadStage, async (req, res) => {
  const { projectId, messageId } = req.params;
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) return res.status(400).json({ error: 'El mensaje está vacío' });
  if (content.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: 'El mensaje es muy largo' });

  const msg = await prisma.stageMessage.findUnique({ where: { id: messageId } });
  if (!msg || msg.projectId !== projectId || msg.stage !== req.stage.key) return res.status(404).json({ error: 'Mensaje no encontrado' });
  if (msg.role !== 'USER' || msg.authorId !== req.user.sub) return res.status(403).json({ error: 'Solo puedes editar tus propios mensajes' });

  const state = await service.loadState(projectId, req.stage.key);
  if (state.status === 'APPROVED') return res.status(409).json({ error: 'La etapa está aprobada. Reábrela para editar.', code: 'STAGE_APPROVED' });

  const updated = await prisma.stageMessage.update({
    where: { id: messageId },
    data: { content, editedAt: new Date() },
    include: { author: { select: { id: true, name: true } } },
  });
  logActivity(projectId, req.user.sub, 'message.edited', { stage: req.stage.key, messageId });
  return res.json({ message: updated });
});

// La IA genera (o regenera) una propuesta completa de la etapa
router.post(`${base}/stages/:stage/generate`, canWrite, loadStage, async (req, res) => {
  const { projectId } = req.params;
  let result;
  try {
    result = await runAI(req, engine.buildGenerateMessages);
  } catch (err) {
    return handleKnownError(err, res);
  }
  const { state, parsed } = result;
  if (!parsed || !parsed.data) return res.status(502).json({ error: 'La IA no devolvió una propuesta válida. Intenta de nuevo.' });

  let newState;
  try {
    newState = await service.saveState(projectId, req.stage.key, {
      data: parsed.data,
      aiItems: Array.isArray(parsed.checklist) ? parsed.checklist : [],
      expectedVersion: state.version,
      userId: req.user.sub,
      fromAI: true,
    });
  } catch (err) {
    return handleKnownError(err, res);
  }

  let assistantMessage = null;
  if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
    assistantMessage = await prisma.stageMessage.create({
      data: { projectId, stage: req.stage.key, role: 'ASSISTANT', content: parsed.reply.trim() },
    });
  }
  await touchProject(projectId);
  logActivity(projectId, req.user.sub, 'stage.generated', { stage: req.stage.key, version: newState.version });
  return res.status(201).json({ state: stateView(req.stage, { ...newState, data: req.stage.normalize(newState.data) }), assistantMessage });
});

// ─── Edición manual (colaborativa, con bloqueo optimista) ───────────────────

router.put(`${base}/stages/:stage/state`, canWrite, loadStage, async (req, res) => {
  const { projectId } = req.params;
  if (!req.body || typeof req.body.data !== 'object' || req.body.data === null) {
    return res.status(400).json({ error: 'Falta "data"' });
  }
  if (req.body.version === undefined) return res.status(400).json({ error: 'Falta "version" (la versión que estabas editando)' });

  const normalized = req.stage.normalize(req.body.data);
  const errors = req.stage.validate(normalized);
  if (errors.length) return res.status(422).json({ error: 'El contenido tiene errores de validación', errors });

  let state;
  try {
    await service.assertUnlocked(projectId, req.stage.key);
    state = await service.saveState(projectId, req.stage.key, {
      data: req.body.data,
      expectedVersion: req.body.version,
      userId: req.user.sub,
    });
  } catch (err) {
    return handleKnownError(err, res);
  }
  await touchProject(projectId);
  logActivity(projectId, req.user.sub, 'stage.updated', { stage: req.stage.key, via: 'manual', version: state.version });
  return res.json({ state: stateView(req.stage, { ...state, data: req.stage.normalize(state.data) }) });
});

// Marcar manualmente un pendiente de la IA como resuelto / pendiente
router.patch(`${base}/stages/:stage/checklist/:itemId`, canWrite, loadStage, async (req, res) => {
  const { projectId } = req.params;
  const itemId = decodeURIComponent(req.params.itemId);
  const status = req.body?.status === 'pending' ? 'pending' : 'resolved';

  const current = await service.loadState(projectId, req.stage.key);
  const item = (current.checklist || []).find((i) => i.id === itemId);
  if (!item) return res.status(404).json({ error: 'Ítem no encontrado' });
  if (item.source !== 'ai') {
    return res.status(400).json({ error: 'Este pendiente lo calcula el sistema a partir de los datos: se resuelve completando la información' });
  }
  if (current.status === 'APPROVED') return res.status(409).json({ error: 'La etapa está aprobada', code: 'STAGE_APPROVED' });

  const aiItems = current.checklist
    .filter((i) => i.source === 'ai')
    .map((i) =>
      i.id === itemId
        ? { ...i, status, manuallyResolved: status === 'resolved' ? { by: req.user.sub, at: new Date().toISOString() } : undefined }
        : i
    );
  const ctx = await service.contextFor(projectId, req.stage.key);
  const checklist = engine.buildChecklist(req.stage, current.data, ctx, aiItems);
  const upd = await prisma.stageState.updateMany({
    where: { id: current.id, version: current.version },
    data: { checklist, version: { increment: 1 }, updatedById: req.user.sub },
  });
  if (!upd.count) return res.status(409).json({ error: 'Otro colaborador modificó la etapa. Recarga.', code: 'VERSION_CONFLICT' });

  logActivity(projectId, req.user.sub, 'checklist.updated', { stage: req.stage.key, item: item.label, status });
  const state = await service.loadState(projectId, req.stage.key);
  return res.json({ state: stateView(req.stage, state) });
});

// Arquitectura: el usuario selecciona y confirma un escenario
router.post(`${base}/stages/ARCHITECTURE/select`, canWrite, async (req, res) => {
  const { projectId } = req.params;
  const stage = getStage('ARCHITECTURE');
  const scenarioId = req.body?.scenarioId;
  if (!SCENARIOS.some((s) => s.id === scenarioId)) return res.status(400).json({ error: 'Escenario inválido' });

  const confirmed = req.body?.confirm !== false;
  let state;
  try {
    await service.assertUnlocked(projectId, 'ARCHITECTURE');
    const current = await service.loadState(projectId, 'ARCHITECTURE');
    state = await service.saveState(projectId, 'ARCHITECTURE', {
      data: current.data,
      selection: { selectedId: scenarioId, confirmed },
      expectedVersion: req.body?.version,
      userId: req.user.sub,
    });
  } catch (err) {
    return handleKnownError(err, res);
  }
  logActivity(projectId, req.user.sub, 'architecture.selected', { scenarioId, confirmed });
  return res.json({ state: stateView(stage, { ...state, data: stage.normalize(state.data) }) });
});

// ─── Aprobación formal y versiones ──────────────────────────────────────────

// Verificación antes de aprobar: contradicciones del borrador con lo ya aprobado y con el documento base.
// Lo que encuentra queda como bloqueante en el checklist de ESTA etapa, donde corregirlo no reabre nada.
router.post(`${base}/stages/:stage/verify`, canWrite, loadStage, async (req, res) => {
  const { projectId } = req.params;
  const [project, state] = await Promise.all([prisma.project.findUnique({ where: { id: projectId } }), service.loadState(projectId, req.stage.key)]);
  if (!state.exists) return res.status(409).json({ error: 'La etapa todavía no tiene contenido que verificar' });
  if (state.status === 'APPROVED') return res.status(409).json({ error: 'La etapa ya está aprobada', code: 'STAGE_APPROVED' });
  const ctx = await service.contextFor(projectId, req.stage.key);

  let issues = [];
  if (Object.keys(ctx).length || project.brief) {
    try {
      const parsed = engine.parseJsonReply(
        await ai.chat(consistency.buildStageCheckMessages(project, req.stage, state.data, ctx), { json: true, maxTokens: ai.maxOutputTokens() })
      );
      issues = consistency.normalizeStageCheck(parsed);
    } catch (err) {
      return handleKnownError(err, res);
    }
  }
  const others = (state.checklist || []).filter((i) => !(i.source === 'ai' && String(i.label).startsWith(consistency.STAGE_CHECK_PREFIX)));
  const checklist = [...others, ...consistency.stageCheckItems(issues)];
  await prisma.stageState.update({ where: { id: state.id }, data: { checklist } });
  logActivity(projectId, req.user.sub, 'stage.verified', { stage: req.stage.key, version: state.version, contradictions: issues.length });
  return res.json({ issues, state: stateView(req.stage, { ...state, checklist, data: req.stage.normalize(state.data) }) });
});

router.post(`${base}/stages/:stage/approve`, ownerOnly, loadStage, async (req, res) => {
  const { projectId } = req.params;
  try {
    await service.assertUnlocked(projectId, req.stage.key);
  } catch (err) {
    return handleKnownError(err, res);
  }
  const current = await service.refreshChecklist(projectId, req.stage.key);
  if (!current.exists) return res.status(409).json({ error: 'La etapa todavía no tiene contenido' });
  if (current.status === 'APPROVED') return res.status(409).json({ error: 'La etapa ya está aprobada', code: 'STAGE_APPROVED' });

  const errors = req.stage.validate(current.data);
  const blocking = engine.pendingBlocking(current.checklist);
  if (errors.length || blocking.length) {
    return res.status(409).json({
      error: 'No se puede aprobar: hay pendientes bloqueantes sin resolver',
      code: 'BLOCKING_PENDING',
      pending: blocking,
      errors,
    });
  }

  const last = await prisma.stageVersion.findFirst({ where: { projectId, stage: req.stage.key }, orderBy: { number: 'desc' } });
  const number = (last?.number || 0) + 1;
  const now = new Date();
  const [, version] = await prisma.$transaction([
    prisma.stageState.update({
      where: { id: current.id },
      data: { status: 'APPROVED', approvedAt: now, approvedById: req.user.sub, checklist: current.checklist, version: { increment: 1 } },
    }),
    prisma.stageVersion.create({
      data: { projectId, stage: req.stage.key, number, data: current.data, approvedById: req.user.sub, createdAt: now },
    }),
  ]);
  logActivity(projectId, req.user.sub, 'stage.approved', { stage: req.stage.key, version: number });
  return res.json({ message: `Etapa aprobada (versión ${number})`, version: { number: version.number, createdAt: version.createdAt } });
});

/**
 * Reabrir en CASCADA: la etapa y todas las posteriores aprobadas vuelven a
 * borrador, porque se construyeron sobre la versión que ahora va a cambiar.
 * Hay que volver a aprobarlas en orden. Sus datos y sus versiones aprobadas
 * anteriores se conservan (historial), y su checklist se recalcula contra
 * la nueva versión de las etapas previas cuando se vuelven a abrir.
 */
router.post(`${base}/stages/:stage/reopen`, ownerOnly, loadStage, async (req, res) => {
  const { projectId } = req.params;
  const current = await service.loadState(projectId, req.stage.key);
  if (current.status !== 'APPROVED') return res.status(409).json({ error: 'La etapa no está aprobada' });

  const later = STAGES.slice(STAGES.findIndex((s) => s.key === req.stage.key) + 1).map((s) => s.key);
  const toReopen = await prisma.stageState.findMany({
    where: { projectId, status: 'APPROVED', stage: { in: [req.stage.key, ...later] } },
    select: { id: true, stage: true },
  });
  await prisma.$transaction(
    toReopen.map((st) => prisma.stageState.update({ where: { id: st.id }, data: { status: 'DRAFT', version: { increment: 1 } } }))
  );

  const cascaded = STAGES.filter((s) => s.key !== req.stage.key && toReopen.some((st) => st.stage === s.key));
  logActivity(projectId, req.user.sub, 'stage.reopened', { stage: req.stage.key, cascade: cascaded.map((s) => s.key) });
  return res.json({
    message: cascaded.length
      ? `Se reabrió "${req.stage.title}" y también ${cascaded.length === 1 ? 'la etapa siguiente' : `las ${cascaded.length} etapas siguientes`} (${cascaded.map((s) => s.title).join(', ')}). Hay que volver a aprobarlas en orden. Las versiones aprobadas anteriores quedan en el historial.`
      : `Se reabrió "${req.stage.title}". La última versión aprobada queda en el historial de versiones.`,
    reopened: [req.stage.key, ...cascaded.map((s) => s.key)],
  });
});

router.get(`${base}/stages/:stage/versions/:number`, canRead, loadStage, async (req, res) => {
  const v = await prisma.stageVersion.findUnique({
    where: { projectId_stage_number: { projectId: req.params.projectId, stage: req.stage.key, number: Number(req.params.number) || 0 } },
  });
  if (!v) return res.status(404).json({ error: 'Versión no encontrada' });
  const data = req.stage.normalize(v.data);
  return res.json({
    version: { number: v.number, createdAt: v.createdAt, approvedById: v.approvedById, data },
    ...(req.stage.key === 'DATABASE' ? { diagram: erDiagram(data) } : {}),
    ...(req.stage.key === 'FRONTEND' ? { diagram: navigationMap(data) } : {}),
  });
});

// ─── Pruebas del producto (derivadas de las etapas aprobadas) ──────────────

router.get(`${base}/tests`, canRead, async (req, res) => {
  const { projectId } = req.params;
  const [approved, ov] = await Promise.all([service.approvedData(projectId), service.overview(projectId)]);
  const plan = buildTestPlan(approved);
  if (String(req.query.format).toLowerCase() === 'md') {
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pruebas.md"');
    return res.send(`# ${project.name} — Pruebas unitarias y funcionales\n\n${testPlanMarkdown(plan)}\n`);
  }
  return res.json({
    plan,
    stages: ov.map((s) => ({ key: s.key, title: s.title, approved: s.status === 'APPROVED', approvedVersion: s.approvedVersion })),
  });
});

// ─── Historial del proyecto ─────────────────────────────────────────────────

router.get(`${base}/history`, canRead, async (req, res) => {
  const take = Math.min(Number(req.query.limit) || 100, 500);
  const entries = await prisma.activityLog.findMany({
    where: { projectId: req.params.projectId },
    orderBy: { createdAt: 'desc' },
    take,
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return res.json({ history: entries });
});

// ─── Revisión final, consistencia y documentos (EPIC 8) ─────────────────────

async function reviewData(projectId) {
  const [ov, approved, states, lastCheck, docs] = await Promise.all([
    service.overview(projectId),
    service.approvedData(projectId),
    Promise.all(STAGES.map((s) => service.refreshChecklist(projectId, s.key))),
    prisma.activityLog.findFirst({ where: { projectId, action: 'review.consistency' }, orderBy: { createdAt: 'desc' } }),
    prisma.projectDocument.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, select: { kind: true, createdAt: true } }),
  ]);
  const byStage = Object.fromEntries(states.map((s) => [s.stage, s]));
  const issues = consistency.deterministicIssues(ov, approved, byStage);
  const key = consistency.versionsKey(approved);
  const aiCheck = lastCheck
    ? { checkedAt: lastCheck.createdAt, upToDate: lastCheck.detail?.versionsKey === key, issues: lastCheck.detail?.issues || [] }
    : null;

  const blockers = [...issues.filter((i) => i.severity === 'error')];
  if (!aiCheck) blockers.push({ severity: 'error', kind: 'consistency', stages: [], message: 'Falta ejecutar la validación de consistencia con IA' });
  else if (!aiCheck.upToDate) blockers.push({ severity: 'error', kind: 'consistency', stages: [], message: 'La validación de consistencia está desactualizada: hubo cambios después. Vuelve a ejecutarla' });
  else aiCheck.issues.filter((i) => i.severity === 'error').forEach((i) => blockers.push({ ...i, kind: 'contradiction' }));

  // Qué hacer, en orden, para poder generar los documentos
  const steps = [];
  const byKind = (k) => issues.filter((i) => i.kind === k);
  const titleOf = (key) => ov.find((x) => x.key === key)?.title || key;
  const reviewStages = [...new Set(byKind('needs_review').map((i) => i.stages[0]))];
  reviewStages.forEach((key) =>
    steps.push({
      kind: 'needs_review',
      stage: key,
      text: `Reabrir "${titleOf(key)}" y resolver: ${byKind('needs_review').filter((i) => i.stages[0] === key).map((i) => i.message).join('; ')}`,
    })
  );
  const draftStages = ov.filter((x) => x.status !== 'APPROVED').map((x) => x.key);
  const outdatedStages = byKind('outdated').map((i) => i.stages[0]);
  if (reviewStages.length || draftStages.length || outdatedStages.length) {
    const firstIdx = Math.min(...[...reviewStages, ...draftStages, ...outdatedStages].map((k) => STAGES.findIndex((x) => x.key === k)));
    const toApprove = STAGES.slice(firstIdx).map((x) => x.title);
    steps.push({
      kind: 'approve',
      stage: STAGES[firstIdx].key,
      text: `Aprobar en orden: ${toApprove.join(' → ')}`,
    });
  }
  if (!aiCheck || !aiCheck.upToDate || steps.length) steps.push({ kind: 'consistency', text: 'Validar consistencia con IA' });
  else
    aiCheck.issues
      .filter((i) => i.severity === 'error')
      .forEach((i) =>
        steps.push({
          kind: 'contradiction',
          stage: i.fixes?.[0]?.stage || i.stages?.[0],
          text: `Resolver la contradicción: ${i.message}${i.fixes?.length ? ` — Cómo: ${i.fixes.map((f) => `${titleOf(f.stage)}: ${f.change}`).join(' · ')}` : ''}`,
        })
      );

  const latestDocs = {};
  docs.forEach((d) => {
    if (!latestDocs[d.kind]) latestDocs[d.kind] = d.createdAt;
  });

  return {
    stages: ov.map((s) => ({
      ...s,
      pending: (byStage[s.key]?.checklist || []).filter((i) => i.status !== 'resolved'),
    })),
    issues,
    aiCheck: aiCheck ? { ...aiCheck, issues: aiCheck.issues.map((i) => ({ ...i, kind: i.severity === 'error' ? 'contradiction' : 'suggestion' })) } : null,
    blockers,
    steps,
    canGenerate: blockers.length === 0,
    documents: latestDocs,
    approved,
  };
}

router.get(`${base}/review`, canRead, async (req, res) => {
  const { approved, ...review } = await reviewData(req.params.projectId);
  return res.json(review);
});

router.post(`${base}/review/consistency`, canWrite, async (req, res) => {
  const { projectId } = req.params;
  const [project, approved, lastCheck] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId } }),
    service.approvedData(projectId),
    prisma.activityLog.findFirst({ where: { projectId, action: 'review.consistency' }, orderBy: { createdAt: 'desc' } }),
  ]);
  if (!Object.keys(approved).length) return res.status(409).json({ error: 'No hay etapas aprobadas que revisar' });

  // Después de la primera revisión completa, las siguientes son de seguimiento: verifican las contradicciones
  // y no vuelven a pedir lo que el equipo ya consideró (las sugerencias no aplicadas quedan para el Anexo K).
  const previous = lastCheck?.detail?.issues || [];
  const applied = new Set((Array.isArray(req.body?.applied) ? req.body.applied : []).map(String));
  const considered = lastCheck ? previous.filter((i) => i.severity !== 'error' && !applied.has(i.message)) : undefined;
  const previousErrors = lastCheck ? previous.filter((i) => i.severity === 'error') : previous;

  let parsed;
  try {
    parsed = engine.parseJsonReply(
      await ai.chat(consistency.buildConsistencyMessages(project, approved, previousErrors, { considered }), { json: true, maxTokens: ai.maxOutputTokens() })
    );
  } catch (err) {
    return handleKnownError(err, res);
  }
  const issues = considered ? consistency.mergeFollowUp(parsed, considered) : consistency.normalizeIssues(parsed);

  await logActivity(projectId, req.user.sub, 'review.consistency', { versionsKey: consistency.versionsKey(approved), issues });
  const { approved: _a, ...review } = await reviewData(projectId);
  return res.json(review);
});

router.post(`${base}/documents/generate`, ownerOnly, async (req, res) => {
  const { projectId } = req.params;
  const review = await reviewData(projectId);
  if (!review.canGenerate) {
    return res.status(409).json({ error: 'No se pueden generar los documentos finales todavía', code: 'REVIEW_BLOCKED', blockers: review.blockers });
  }
  const project = await prisma.project.findUnique({ where: { id: projectId } });

  // Tres redacciones en paralelo: panorama y guía de funcionamiento de la especificación, y la arquitectura
  const jobs = documents.documentJobs(project, review.approved);
  let outputs;
  try {
    // Si el límite de uso de la IA (429) corta una de las llamadas, se reintenta esa sola con espera creciente
    const withRetry = async (messages, attempt = 0) => {
      try {
        return await ai.chat(messages, { maxTokens: ai.maxOutputTokens() });
      } catch (err) {
        if (err?.status !== 429 || attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 20000 * (attempt + 1)));
        return withRetry(messages, attempt + 1);
      }
    };
    outputs = await Promise.all(jobs.map((j, i) => new Promise((r) => setTimeout(r, i * 3000)).then(() => withRetry(j.messages))));
  } catch (err) {
    return handleKnownError(err, res);
  }
  const bodyOf = (kind, part) => outputs[jobs.findIndex((j) => j.kind === kind && j.part === part)] || '';

  const created = await prisma.$transaction(
    ['SPECIFICATION', 'ARCHITECTURE'].map((kind) =>
      prisma.projectDocument.create({
        data: {
          projectId,
          kind,
          // Las sugerencias de la revisión final que no se aplicaron quedan documentadas (no bloquean)
          content: documents.assemble(kind, bodyOf(kind, 'main'), review.approved, review.aiCheck?.issues || [], bodyOf(kind, 'guide')),
          generatedById: req.user.sub,
        },
      })
    )
  );
  logActivity(projectId, req.user.sub, 'documents.generated', { ids: created.map((d) => d.id) });
  return res.status(201).json({ documents: created.map((d) => ({ id: d.id, kind: d.kind, createdAt: d.createdAt })) });
});

router.get(`${base}/documents`, canRead, async (req, res) => {
  const docs = await prisma.projectDocument.findMany({ where: { projectId: req.params.projectId }, orderBy: { createdAt: 'desc' } });
  const latest = {};
  docs.forEach((d) => {
    if (!latest[d.kind]) latest[d.kind] = d;
  });
  return res.json({ documents: Object.values(latest) });
});

router.get(`${base}/documents/:kind/download`, canRead, async (req, res) => {
  const kind = String(req.params.kind).toUpperCase();
  if (!documents.TITLES[kind]) return res.status(400).json({ error: 'Tipo de documento inválido' });
  const doc = await prisma.projectDocument.findFirst({ where: { projectId: req.params.projectId, kind }, orderBy: { createdAt: 'desc' } });
  if (!doc) return res.status(404).json({ error: 'Ese documento todavía no se ha generado' });
  const project = await prisma.project.findUnique({ where: { id: req.params.projectId } });
  const name = `${(project.name.normalize('NFD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'proyecto')}-${kind === 'SPECIFICATION' ? 'especificacion' : 'arquitectura'}.md`;
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  return res.send(doc.content);
});

module.exports = router;
