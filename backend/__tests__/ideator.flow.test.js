// Prueba funcional end-to-end del Ideator (Sprint 10): crear proyecto →
// definir cada etapa con la IA → aprobar → validar consistencia → generar
// los documentos finales. La IA (Azure OpenAI) se simula con jest.spyOn,
// así el test es determinístico y corre en CI sin gastar cuota.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const app = require('../server');
const prisma = require('../lib/prisma');
const ai = require('../services/ai');
const tokens = require('../lib/tokens');
const F = require('./helpers/fixtures');

const suffix = Date.now();
const cookieFor = (u) => `token=${tokens.signAccess(u)}`;
let owner, editor, viewer, outsider, projectId;

const aiJson = (obj) => jest.spyOn(ai, 'chat').mockResolvedValueOnce(JSON.stringify(obj));
const stageUrl = (stage, rest = '') => `/api/projects/${projectId}/stages/${stage}${rest}`;
const as = (u) => ({
  get: (url) => request(app).get(url).set('Cookie', cookieFor(u)),
  post: (url, body) => request(app).post(url).set('Cookie', cookieFor(u)).send(body),
  put: (url, body) => request(app).put(url).set('Cookie', cookieFor(u)).send(body),
  patch: (url, body) => request(app).patch(url).set('Cookie', cookieFor(u)).send(body),
});

async function version(stage) {
  return (await as(owner).get(stageUrl(stage))).body.state.version;
}

beforeAll(async () => {
  [owner, editor, viewer, outsider] = await Promise.all(
    ['owner', 'editor', 'viewer', 'outsider'].map((n) => prisma.user.create({ data: { email: `flow-${n}-${suffix}@example.com`, name: n } }))
  );
  const res = await as(owner).post('/api/projects', { name: 'TutorMatch', description: 'Conecta estudiantes con tutores' });
  projectId = res.body.project.id;
  await prisma.projectMember.createMany({
    data: [
      { projectId, userId: editor.id, role: 'EDITOR', status: 'ACCEPTED' },
      { projectId, userId: viewer.id, role: 'VIEWER', status: 'ACCEPTED' },
    ],
  });
});

afterAll(async () => {
  jest.restoreAllMocks();
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [owner, editor, viewer, outsider].map((u) => u.id) } } });
});

afterEach(() => jest.restoreAllMocks());

describe('Etapa 1 — Problema: motor conversacional + checklist bloqueante', () => {
  test('el estado inicial muestra el saludo y todos los bloqueantes', async () => {
    const res = await as(viewer).get(stageUrl('PROBLEM'));
    expect(res.status).toBe(200);
    expect(res.body.stage.greeting).toMatch(/problema/);
    expect(res.body.locked).toBe(false);
  });

  test('un VIEWER no puede conversar (403) y un no-miembro no ve nada (404)', async () => {
    expect((await as(viewer).post(stageUrl('PROBLEM', '/messages'), { content: 'hola' })).status).toBe(403);
    expect((await as(outsider).get(stageUrl('PROBLEM'))).status).toBe(404);
  });

  test('el editor conversa: la IA responde, guarda datos parciales y pendientes', async () => {
    aiJson({
      reply: '¡Buena idea! ¿Quiénes son tus usuarios?',
      data: { problem: F.PROBLEM.problem, need: F.PROBLEM.need },
      checklist: [{ label: '¿Cobrarán por las tutorías?', type: 'blocking', status: 'pending' }],
    });
    const res = await as(editor).post(stageUrl('PROBLEM', '/messages'), { content: 'Quiero conectar estudiantes con tutores', version: 0 });
    expect(res.status).toBe(201);
    expect(res.body.assistantMessage.content).toMatch(/usuarios/);
    expect(res.body.state.data.problem).toBe(F.PROBLEM.problem);
    expect(res.body.state.version).toBe(1);
    const labels = res.body.state.checklist.map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(['¿Cobrarán por las tutorías?', 'Identificar al menos un tipo de usuario objetivo']));

    // El historial queda guardado y asociado al autor
    const st = await as(viewer).get(stageUrl('PROBLEM'));
    expect(st.body.messages).toHaveLength(2);
    expect(st.body.messages[0].author.id).toBe(editor.id);
  });

  test('si la IA falla, no se guarda nada y se informa el error', async () => {
    jest.spyOn(ai, 'chat').mockRejectedValueOnce(new ai.AIError('La IA tardó demasiado en responder', 504));
    const res = await as(editor).post(stageUrl('PROBLEM', '/messages'), { content: 'hola?' });
    expect(res.status).toBe(504);
    const st = await as(viewer).get(stageUrl('PROBLEM'));
    expect(st.body.messages).toHaveLength(2);
  });

  test('el autor puede editar su respuesta previa; otro usuario no', async () => {
    const st = await as(editor).get(stageUrl('PROBLEM'));
    const mine = st.body.messages.find((m) => m.role === 'USER');
    const ok = await as(editor).patch(stageUrl('PROBLEM', `/messages/${mine.id}`), { content: 'Conectar estudiantes y tutores verificados' });
    expect(ok.status).toBe(200);
    expect(ok.body.message.editedAt).toBeTruthy();
    expect((await as(owner).patch(stageUrl('PROBLEM', `/messages/${mine.id}`), { content: 'x' })).status).toBe(403);
  });

  test('no se puede aprobar con bloqueantes pendientes (409 con la lista)', async () => {
    const res = await as(owner).post(stageUrl('PROBLEM', '/approve'));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BLOCKING_PENDING');
    expect(res.body.pending.length).toBeGreaterThan(0);
  });

  test('la etapa siguiente está bloqueada mientras esta no se apruebe', async () => {
    const res = await as(editor).post(stageUrl('MVP', '/messages'), { content: 'hola' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STAGE_LOCKED');
  });

  test('edición concurrente: el segundo que guarda con una versión vieja recibe 409', async () => {
    const v = await version('PROBLEM');
    const first = await as(owner).put(stageUrl('PROBLEM', '/state'), { data: F.PROBLEM, version: v });
    expect(first.status).toBe(200);
    const second = await as(editor).put(stageUrl('PROBLEM', '/state'), { data: { ...F.PROBLEM, problem: 'otra cosa' }, version: v });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('VERSION_CONFLICT');
    // y no pisó el cambio del primero
    expect((await as(viewer).get(stageUrl('PROBLEM'))).body.state.data.problem).toBe(F.PROBLEM.problem);
  });

  test('los pendientes de la IA se pueden marcar resueltos; los de reglas no', async () => {
    const st = (await as(editor).get(stageUrl('PROBLEM'))).body.state;
    const aiItem = st.checklist.find((i) => i.source === 'ai');
    const res = await as(editor).patch(stageUrl('PROBLEM', `/checklist/${encodeURIComponent(aiItem.id)}`), { status: 'resolved' });
    expect(res.status).toBe(200);
    expect(res.body.state.progress.blocking).toBe(0);

    const rule = { id: 'rule:problem.context' };
    expect((await as(editor).patch(stageUrl('PROBLEM', `/checklist/${encodeURIComponent(rule.id)}`), {})).status).toBe(404);
  });

  test('un EDITOR no puede aprobar (solo el owner)', async () => {
    expect((await as(editor).post(stageUrl('PROBLEM', '/approve'))).status).toBe(403);
  });

  test('el owner aprueba → versión 1 inmutable', async () => {
    const res = await as(owner).post(stageUrl('PROBLEM', '/approve'));
    expect(res.status).toBe(200);
    expect(res.body.version.number).toBe(1);

    // inmutable: ni edición manual ni IA
    const v = await version('PROBLEM');
    expect((await as(owner).put(stageUrl('PROBLEM', '/state'), { data: F.PROBLEM, version: v })).status).toBe(409);
    expect((await as(editor).post(stageUrl('PROBLEM', '/messages'), { content: 'cambio' })).status).toBe(409);
  });
});

describe('Etapas 2 a 6 — generación con IA, validación y aprobación', () => {
  test('MVP: la IA genera la propuesta y se aprueba', async () => {
    aiJson({ reply: 'Propuesta de MVP lista', data: F.MVP, checklist: [] });
    const res = await as(editor).post(stageUrl('MVP', '/generate'), {});
    expect(res.status).toBe(201);
    expect(res.body.state.progress.blocking).toBe(0);
    expect((await as(owner).post(stageUrl('MVP', '/approve'))).status).toBe(200);
  });

  test('Base de datos: edición manual inválida → 422; modelo válido + diagrama ER; aprobación', async () => {
    const bad = await as(editor).put(stageUrl('DATABASE', '/state'), {
      data: { entities: [{ name: 'x', attributes: [{ name: 'nombre', type: 'TEXT' }] }] },
      version: 0,
    });
    expect(bad.status).toBe(422);
    expect(bad.body.errors.join()).toMatch(/clave primaria/);

    aiJson({ reply: 'Modelo propuesto', data: F.DATABASE, checklist: [] });
    const gen = await as(editor).post(stageUrl('DATABASE', '/generate'), {});
    expect(gen.status).toBe(201);
    expect(gen.body.state.diagram).toMatch(/erDiagram/);
    expect((await as(owner).post(stageUrl('DATABASE', '/approve'))).status).toBe(200);
  });

  test('API: la IA recibe el modelo aprobado como contexto', async () => {
    const spy = aiJson({ reply: 'Endpoints listos', data: F.API, checklist: [] });
    const gen = await as(editor).post(stageUrl('API', '/generate'), {});
    expect(gen.status).toBe(201);
    const system = spy.mock.calls[0][0][0].content;
    expect(system).toMatch(/Base de datos \(aprobado\)/);
    expect(system).toMatch(/"student_id"/);
    expect((await as(owner).post(stageUrl('API', '/approve'))).status).toBe(200);
  });

  test('Frontend: pantallas, mockups y mapa de navegación', async () => {
    aiJson({ reply: 'Pantallas listas', data: F.FRONTEND, checklist: [] });
    const gen = await as(editor).post(stageUrl('FRONTEND', '/generate'), {});
    expect(gen.status).toBe(201);
    expect(gen.body.state.diagram).toMatch(/flowchart/);
    expect(gen.body.state.progress.blocking).toBe(0);
    expect((await as(owner).post(stageUrl('FRONTEND', '/approve'))).status).toBe(200);
  });

  test('Arquitectura: la IA evalúa los 5 escenarios pero no puede confirmar por el usuario', async () => {
    aiJson({ reply: 'Te recomiendo SPA + API REST', data: F.ARCHITECTURE_AI, checklist: [] });
    const gen = await as(editor).post(stageUrl('ARCHITECTURE', '/generate'), {});
    expect(gen.status).toBe(201);
    expect(gen.body.state.data.evaluations).toHaveLength(5);
    expect(gen.body.state.data.confirmed).toBe(false);
    expect((await as(owner).post(stageUrl('ARCHITECTURE', '/approve'))).status).toBe(409);
  });

  test('Arquitectura: elegir un escenario incompatible queda marcado como bloqueante', async () => {
    const v = await version('ARCHITECTURE');
    const res = await as(editor).post(stageUrl('ARCHITECTURE', '/select'), { scenarioId: 'SERVERLESS_BAAS', version: v });
    expect(res.status).toBe(200);
    expect(res.body.state.checklist.some((i) => i.type === 'blocking' && /documental/.test(i.label))).toBe(true);
  });

  test('Arquitectura: seleccionar y confirmar el recomendado → se puede aprobar', async () => {
    const v = await version('ARCHITECTURE');
    const res = await as(editor).post(stageUrl('ARCHITECTURE', '/select'), { scenarioId: 'SPA_REST', confirm: true, version: v });
    expect(res.body.state.data).toMatchObject({ selectedId: 'SPA_REST', confirmed: true });
    expect(res.body.state.progress.blocking).toBe(0);
    expect((await as(owner).post(stageUrl('ARCHITECTURE', '/approve'))).status).toBe(200);
  });
});

describe('Cierre — consistencia, revisión consolidada y documentos finales', () => {
  test('sin validación de consistencia no se pueden generar los documentos', async () => {
    const review = await as(viewer).get(`/api/projects/${projectId}/review`);
    expect(review.body.canGenerate).toBe(false);
    expect(review.body.blockers.map((b) => b.message).join()).toMatch(/validación de consistencia/);
    expect((await as(owner).post(`/api/projects/${projectId}/documents/generate`)).status).toBe(409);
  });

  test('la IA detecta una contradicción → bloquea; al resolverla se habilita', async () => {
    aiJson({
      issues: [
        {
          severity: 'error',
          stages: ['API'],
          message: 'Falta un endpoint para que el tutor vea su agenda',
          fixes: [
            { stage: 'FRONTEND', change: 'Conectar la pantalla de agenda al nuevo endpoint' },
            { stage: 'API', change: 'Agregar GET /tutores/:id/agenda' },
          ],
        },
      ],
    });
    let res = await as(editor).post(`/api/projects/${projectId}/review/consistency`);
    expect(res.status).toBe(200);
    expect(res.body.canGenerate).toBe(false);
    // La corrección recomendada viaja ordenada por etapa y aparece en los pasos a seguir
    expect(res.body.aiCheck.issues[0].fixes.map((f) => f.stage)).toEqual(['API', 'FRONTEND']);
    const step = res.body.steps.find((st) => st.kind === 'contradiction');
    expect(step.stage).toBe('API');
    expect(step.text).toMatch(/Cómo: API: Agregar GET \/tutores\/:id\/agenda/);

    aiJson({ issues: [{ severity: 'warning', stages: ['FRONTEND'], message: 'Podrías agregar un perfil del tutor' }] });
    res = await as(editor).post(`/api/projects/${projectId}/review/consistency`);
    expect(res.body.canGenerate).toBe(true);
    expect(res.body.stages.every((s) => s.status === 'APPROVED')).toBe(true);
  });

  test('genera los 2 Markdown autocontenidos (con anexos SQL y endpoints) y se pueden descargar', async () => {
    jest
      .spyOn(ai, 'chat')
      .mockResolvedValueOnce('# TutorMatch — Especificación del producto\n## 1. Resumen\nTexto')
      .mockResolvedValueOnce('# TutorMatch — Arquitectura definitiva\n## 1. Resumen\nTexto');
    const gen = await as(owner).post(`/api/projects/${projectId}/documents/generate`);
    expect(gen.status).toBe(201);
    expect(gen.body.documents.map((d) => d.kind).sort()).toEqual(['ARCHITECTURE', 'SPECIFICATION']);

    const spec = await as(viewer).get(`/api/projects/${projectId}/documents/specification/download`);
    expect(spec.status).toBe(200);
    expect(spec.headers['content-type']).toMatch(/markdown/);
    expect(spec.text).toMatch(/CREATE TABLE "users"/);
    expect(spec.text).toMatch(/\/api\/sessions\/:id/);

    expect(spec.text).toMatch(/### F.1 Pruebas unitarias/);
    expect(spec.text).toMatch(/### F.2 Pruebas funcionales/);

    const archDoc = await as(viewer).get(`/api/projects/${projectId}/documents/ARCHITECTURE/download`);
    expect(archDoc.text).toMatch(/DATABASE_URL/);
    expect(archDoc.text).toMatch(/React \+ Vite/);
  });

  test('tras 2 validaciones, si solo quedan contradicciones de la IA, el dueño puede generar igual y quedan como pendientes en el anexo', async () => {
    aiJson({
      issues: [
        { severity: 'error', stages: ['API'], message: 'El tutor no puede cancelar una sesión ya confirmada', fixes: [{ stage: 'API', change: 'Agregar DELETE /sessions/:id' }] },
      ],
    });
    const res = await as(editor).post(`/api/projects/${projectId}/review/consistency`);
    expect(res.body.canGenerate).toBe(false);
    expect(res.body.reviewRounds).toBeGreaterThanOrEqual(2);
    expect(res.body.canForce).toBe(true);

    // Sin "force" sigue bloqueado; solo el dueño puede forzar
    expect((await as(owner).post(`/api/projects/${projectId}/documents/generate`)).status).toBe(409);
    expect((await as(editor).post(`/api/projects/${projectId}/documents/generate`).send({ force: true })).status).toBe(403);

    jest
      .spyOn(ai, 'chat')
      .mockResolvedValueOnce('# TutorMatch — Especificación del producto\n## 1. Resumen\nTexto')
      .mockResolvedValueOnce('# TutorMatch — Arquitectura definitiva\n## 1. Resumen\nTexto');
    const gen = await as(owner).post(`/api/projects/${projectId}/documents/generate`).send({ force: true });
    expect(gen.status).toBe(201);
    const spec = await as(viewer).get(`/api/projects/${projectId}/documents/specification/download`);
    expect(spec.text).toMatch(/Observaciones abiertas[\s\S]*\*\*\[Contradicción pendiente\]\*\* El tutor no puede cancelar/);

    // Se deja la revisión limpia para las pruebas siguientes
    aiJson({ issues: [] });
    expect((await as(editor).post(`/api/projects/${projectId}/review/consistency`)).body.canGenerate).toBe(true);
  });

  test('pestaña Pruebas del proyecto: unitarias y funcionales del producto, para cualquier miembro y nadie más', async () => {
    const res = await as(viewer).get(`/api/projects/${projectId}/tests`);
    expect(res.status).toBe(200);
    expect(res.body.plan.unit.length).toBeGreaterThan(0);
    expect(res.body.plan.functional.length).toBeGreaterThan(0);
    expect(res.body.plan.unit.map((t) => t.area)).toContain('Reglas de negocio');
    expect(res.body.plan.functional[0].area).toBe('Recorrido principal');
    expect(res.body.stages.every((s) => s.approved)).toBe(true);

    const md = await as(viewer).get(`/api/projects/${projectId}/tests?format=md`);
    expect(md.headers['content-type']).toMatch(/markdown/);
    expect(md.text).toMatch(/^# TutorMatch — Pruebas unitarias y funcionales/);

    expect((await as(outsider).get(`/api/projects/${projectId}/tests`)).status).toBe(404);
    expect((await request(app).get(`/api/projects/${projectId}/tests`)).status).toBe(401);
  });

  test('si una etapa aprobada quedó incompleta (cambió una regla), se marca "requiere revisión" y la revisión dice qué hacer', async () => {
    // Simula que MVP se aprobó cuando todavía no se exigían todos los casos borde
    const v = await prisma.stageVersion.findFirst({ where: { projectId, stage: 'MVP' }, orderBy: { number: 'desc' } });
    const incompleto = { ...v.data, edgeCases: v.data.edgeCases.filter((e) => !['INVALID_DATA', 'ACTION_NOT_POSSIBLE'].includes(e.category)) };
    await prisma.stageVersion.update({ where: { id: v.id }, data: { data: incompleto } });

    const stages = (await as(viewer).get(`/api/projects/${projectId}/stages`)).body.stages;
    const mvp = stages.find((s) => s.key === 'MVP');
    expect(mvp.status).toBe('APPROVED');
    expect(mvp.needsReview).toBe(true);
    expect(mvp.reviewItems.join(' ')).toMatch(/datos inválidos/);
    expect(stages.find((s) => s.key === 'PROBLEM').needsReview).toBe(false);

    const st = await as(viewer).get(stageUrl('MVP'));
    expect(st.body.needsReview).toBe(true);

    const review = (await as(viewer).get(`/api/projects/${projectId}/review`)).body;
    expect(review.canGenerate).toBe(false);
    expect(review.steps[0]).toMatchObject({ kind: 'needs_review', stage: 'MVP' });
    expect(review.steps[0].text).toMatch(/^Reabrir "MVP y requisitos"/);
    expect(review.steps.map((x) => x.kind)).toEqual(['needs_review', 'approve', 'consistency']);
    expect(review.steps[1].text).toMatch(/MVP y requisitos → Base de datos → API → Frontend → Arquitectura/);
    // Sin duplicados y sin llamar "contradicción" a un pendiente
    const keys = review.issues.map((i) => `${i.stages.join()}|${i.message}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(review.issues.filter((i) => i.stages[0] === 'MVP').every((i) => i.kind === 'needs_review')).toBe(true);

    await prisma.stageVersion.update({ where: { id: v.id }, data: { data: v.data } });
  });

  test('solo el dueño puede reabrir una etapa', async () => {
    expect((await as(editor).post(stageUrl('MVP', '/reopen'))).status).toBe(403);
  });

  test('reabrir una etapa reabre EN CASCADA todas las posteriores y bloquea el cierre', async () => {
    const before = (await as(viewer).get(stageUrl('DATABASE'))).body.state.data;
    const res = await as(owner).post(stageUrl('MVP', '/reopen'));
    expect(res.status).toBe(200);
    expect(res.body.reopened).toEqual(['MVP', 'DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE']);
    expect(res.body.message).toMatch(/las 4 etapas siguientes/);

    const stages = (await as(viewer).get(`/api/projects/${projectId}/stages`)).body.stages;
    expect(stages.find((s) => s.key === 'PROBLEM').status).toBe('APPROVED');
    ['MVP', 'DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE'].forEach((k) => expect(stages.find((s) => s.key === k).status).toBe('DRAFT'));
    // MVP se puede editar; las siguientes quedan bloqueadas hasta volver a aprobar en orden
    expect(stages.find((s) => s.key === 'MVP').locked).toBe(false);
    ['DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE'].forEach((k) => expect(stages.find((s) => s.key === k).locked).toBe(true));
    expect((await as(owner).post(stageUrl('DATABASE', '/approve'))).status).toBe(409);

    // Lo definido en las etapas siguientes se conserva (no se pierde trabajo)
    expect((await as(viewer).get(stageUrl('DATABASE'))).body.state.data.entities).toEqual(before.entities);

    const review = await as(viewer).get(`/api/projects/${projectId}/review`);
    expect(review.body.canGenerate).toBe(false);

    // La versión aprobada anterior sigue accesible en el historial
    const v1 = await as(viewer).get(stageUrl('MVP', '/versions/1'));
    expect(v1.status).toBe(200);
    expect(v1.body.version.data.features).toHaveLength(3);
  });

  test('al volver a aprobar en orden, cada etapa queda con una versión nueva', async () => {
    expect((await as(owner).post(stageUrl('MVP', '/approve'))).status).toBe(200);
    const stages = (await as(viewer).get(`/api/projects/${projectId}/stages`)).body.stages;
    expect(stages.find((s) => s.key === 'DATABASE').locked).toBe(false);
    expect(stages.find((s) => s.key === 'API').locked).toBe(true);
    const db = await as(owner).post(stageUrl('DATABASE', '/approve'));
    expect(db.status).toBe(200);
    expect(db.body.version.number).toBe(2);
  });

  test('reabrir una etapa intermedia no afecta a las anteriores', async () => {
    const res = await as(owner).post(stageUrl('DATABASE', '/reopen'));
    expect(res.body.reopened).toEqual(['DATABASE']);
    const stages = (await as(viewer).get(`/api/projects/${projectId}/stages`)).body.stages;
    expect(stages.find((s) => s.key === 'MVP').status).toBe('APPROVED');
  });

  test('el historial registra las acciones del flujo', async () => {
    const res = await as(viewer).get(`/api/projects/${projectId}/history`);
    const actions = new Set(res.body.history.map((h) => h.action));
    ['stage.updated', 'stage.generated', 'stage.approved', 'architecture.selected', 'review.consistency', 'documents.generated', 'stage.reopened'].forEach((a) =>
      expect(actions.has(a)).toBe(true)
    );
  });
});
