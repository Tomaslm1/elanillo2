// Prueba funcional (API + BD) del registro de supuestos, desde la
// perspectiva del equipo: la IA propone un supuesto cuando el usuario no
// sabe algo, un supuesto de impacto alto impide aprobar hasta que alguien
// lo confirma, y regenerar la etapa no borra los supuestos existentes.
// La IA se simula con jest.spyOn.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const app = require('../server');
const prisma = require('../lib/prisma');
const ai = require('../services/ai');
const tokens = require('../lib/tokens');
const F = require('./helpers/fixtures');

const suffix = Date.now();
const cookieFor = (u) => `token=${tokens.signAccess(u)}`;
let owner, viewer, projectId;

const aiJson = (obj) => jest.spyOn(ai, 'chat').mockResolvedValueOnce(JSON.stringify(obj));
const url = (rest = '') => `/api/projects/${projectId}/stages/PROBLEM${rest}`;
const as = (u) => ({
  get: (p) => request(app).get(p).set('Cookie', cookieFor(u)),
  post: (p, body) => request(app).post(p).set('Cookie', cookieFor(u)).send(body),
  put: (p, body) => request(app).put(p).set('Cookie', cookieFor(u)).send(body),
});

const HIGH = { id: 'sup_alcance', text: 'Solo estudiantes de una universidad en el MVP', reason: 'Acota el piloto', impact: 'high', confirmed: false, source: 'ai' };

beforeAll(async () => {
  [owner, viewer] = await Promise.all(
    ['owner', 'viewer'].map((n) => prisma.user.create({ data: { email: `sup-${n}-${suffix}@example.com`, name: n } }))
  );
  const res = await as(owner).post('/api/projects', { name: 'Supuestos', description: 'Proyecto de prueba' });
  projectId = res.body.project.id;
  await prisma.projectMember.create({ data: { projectId, userId: viewer.id, role: 'VIEWER', status: 'ACCEPTED' } });
});

afterAll(async () => {
  jest.restoreAllMocks();
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [owner.id, viewer.id] } } });
});

afterEach(() => jest.restoreAllMocks());

describe('Supuestos — flujo del equipo', () => {
  test('cuando el usuario pide que Ideator asuma, el supuesto queda registrado y visible para todos', async () => {
    aiJson({
      reply: 'Asumo que el MVP parte con una sola universidad. ¿Lo confirmas?',
      data: { ...F.PROBLEM, assumptions: [HIGH] },
      checklist: [],
    });
    const res = await as(owner).post(url('/messages'), { content: 'No sé cuántas universidades, asume lo que te parezca', version: 0 });
    expect(res.status).toBe(201);
    expect(res.body.state.data.assumptions).toEqual([expect.objectContaining({ id: 'sup_alcance', impact: 'high', confirmed: false })]);

    const seen = await as(viewer).get(url());
    expect(seen.body.state.data.assumptions[0].text).toBe(HIGH.text);
  });

  test('un supuesto de impacto alto sin confirmar impide aprobar la etapa (409)', async () => {
    const res = await as(owner).post(url('/approve'));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('BLOCKING_PENDING');
    expect(res.body.pending.map((i) => i.label).join(' ')).toMatch(/Confirmar o corregir el supuesto/);
  });

  test('si la IA regenera la etapa sin mencionar los supuestos, no se pierden', async () => {
    const { version } = (await as(owner).get(url())).body.state;
    aiJson({ reply: 'Actualicé el contexto.', data: { ...F.PROBLEM, context: 'Contexto actualizado' }, checklist: [] });
    const res = await as(owner).post(url('/generate'), { version });
    expect(res.status).toBe(201);
    expect(res.body.state.data.context).toBe('Contexto actualizado');
    expect(res.body.state.data.assumptions.map((a) => a.id)).toEqual(['sup_alcance']);
  });

  test('un VIEWER no puede confirmar supuestos (403)', async () => {
    const { data, version } = (await as(owner).get(url())).body.state;
    const res = await as(viewer).put(url('/state'), { data: { ...data, assumptions: [{ ...HIGH, confirmed: true }] }, version });
    expect(res.status).toBe(403);
  });

  test('el dueño confirma el supuesto y agrega uno propio', async () => {
    const { data, version } = (await as(owner).get(url())).body.state;
    const own = { text: 'Las métricas se miden mensualmente', impact: 'low', source: 'user' };
    const saved = await as(owner).put(url('/state'), { data: { ...data, assumptions: [{ ...HIGH, confirmed: true }, own] }, version });
    expect(saved.status).toBe(200);
    expect(saved.body.state.data.assumptions).toHaveLength(2);
    expect(saved.body.state.data.assumptions[1]).toMatchObject({ source: 'user', confirmed: false, impact: 'low' });

  });

  test('la IA no puede borrar un supuesto del equipo ni quitarle la confirmación a uno ya confirmado', async () => {
    const { version } = (await as(owner).get(url())).body.state;
    aiJson({ reply: 'Ajusté los supuestos.', data: { ...F.PROBLEM, assumptions: [{ ...HIGH, confirmed: false }] }, checklist: [] });
    const res = await as(owner).post(url('/messages'), { content: 'Revisa los supuestos', version });
    expect(res.status).toBe(201);
    const list = res.body.state.data.assumptions;
    expect(list.find((a) => a.id === 'sup_alcance').confirmed).toBe(true);
    expect(list.some((a) => a.source === 'user' && /mensualmente/.test(a.text))).toBe(true);

    const approved = await as(owner).post(url('/approve'));
    expect(approved.status).toBe(200);
  });
});
