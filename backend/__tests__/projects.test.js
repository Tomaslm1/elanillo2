// Proyectos, invitaciones e historial (Sprint 3), contra la BD.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const app = require('../server');
const prisma = require('../lib/prisma');
const tokens = require('../lib/tokens');

const suffix = Date.now();
const cookieFor = (u) => `token=${tokens.signAccess(u)}`;
let owner, invitee, outsider, project;

beforeAll(async () => {
  [owner, invitee, outsider] = await Promise.all(
    ['owner', 'invitee', 'outsider'].map((n) => prisma.user.create({ data: { email: `proj-${n}-${suffix}@example.com`, name: n } }))
  );
});
afterAll(async () => {
  await prisma.project.deleteMany({ where: { createdById: { in: [owner.id, invitee.id, outsider.id] } } });
  await prisma.user.deleteMany({ where: { id: { in: [owner.id, invitee.id, outsider.id] } } });
});

describe('Crear y listar proyectos', () => {
  test('POST /projects crea un proyecto privado con el creador como OWNER (201)', async () => {
    const res = await request(app).post('/api/projects').set('Cookie', cookieFor(owner)).send({ name: 'TutorMatch', description: 'Tutores' });
    expect(res.status).toBe(201);
    expect(res.body.project).toMatchObject({ name: 'TutorMatch', isPrivate: true, myRole: 'OWNER' });
    project = res.body.project;

    const m = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: owner.id } } });
    expect(m).toMatchObject({ role: 'OWNER', status: 'ACCEPTED' });
  });

  test('sin nombre → 400; sin sesión → 401', async () => {
    expect((await request(app).post('/api/projects').set('Cookie', cookieFor(owner)).send({})).status).toBe(400);
    expect((await request(app).post('/api/projects').send({ name: 'x' })).status).toBe(401);
  });

  test('GET /projects lista solo los proyectos propios', async () => {
    const mine = await request(app).get('/api/projects').set('Cookie', cookieFor(owner));
    expect(mine.body.projects.map((p) => p.id)).toContain(project.id);
    const other = await request(app).get('/api/projects').set('Cookie', cookieFor(outsider));
    expect(other.body.projects.map((p) => p.id)).not.toContain(project.id);
  });

  test('un proyecto privado no es visible para un no-miembro (404)', async () => {
    expect((await request(app).get(`/api/projects/${project.id}`).set('Cookie', cookieFor(outsider))).status).toBe(404);
  });
});

describe('Invitar colaboradores (POST /projects/:id/invite)', () => {
  test('el owner invita por email con un rol → 201 PENDING', async () => {
    const res = await request(app)
      .post(`/api/projects/${project.id}/invite`)
      .set('Cookie', cookieFor(owner))
      .send({ email: invitee.email, role: 'EDITOR' });
    expect(res.status).toBe(201);
    expect(res.body.member).toMatchObject({ role: 'EDITOR', status: 'PENDING' });
  });

  test('invitar de nuevo a alguien que ya es miembro/invitado → 409', async () => {
    const res = await request(app).post(`/api/projects/${project.id}/members`).set('Cookie', cookieFor(owner)).send({ email: invitee.email });
    expect(res.status).toBe(409);
  });

  test('email sin cuenta → 404; rol inválido → 400', async () => {
    expect((await request(app).post(`/api/projects/${project.id}/invite`).set('Cookie', cookieFor(owner)).send({ email: 'x@nada.cl' })).status).toBe(404);
    expect((await request(app).post(`/api/projects/${project.id}/invite`).set('Cookie', cookieFor(owner)).send({ email: outsider.email, role: 'OWNER' })).status).toBe(400);
  });

  test('un invitado PENDING no ve el proyecto todavía, y no puede invitar', async () => {
    expect((await request(app).get(`/api/projects/${project.id}`).set('Cookie', cookieFor(invitee))).status).toBe(404);
  });

  test('el invitado ve y acepta su invitación; un EDITOR no puede invitar (403)', async () => {
    const list = await request(app).get('/api/invitations').set('Cookie', cookieFor(invitee));
    const inv = list.body.invitations.find((i) => i.project.id === project.id);
    expect(inv).toBeTruthy();

    // otra persona no puede aceptar una invitación ajena
    expect((await request(app).post(`/api/invitations/${inv.id}/accept`).set('Cookie', cookieFor(outsider))).status).toBe(404);

    expect((await request(app).post(`/api/invitations/${inv.id}/accept`).set('Cookie', cookieFor(invitee))).status).toBe(200);

    const detail = await request(app).get(`/api/projects/${project.id}`).set('Cookie', cookieFor(invitee));
    expect(detail.status).toBe(200);
    expect(detail.body.project.myRole).toBe('EDITOR');
    expect(detail.body.project.members.find((m) => m.user.id === invitee.id).status).toBe('ACCEPTED');

    const res = await request(app).post(`/api/projects/${project.id}/invite`).set('Cookie', cookieFor(invitee)).send({ email: outsider.email });
    expect(res.status).toBe(403);
  });
});

describe('Historial de cambios', () => {
  test('cada modificación queda registrada con usuario y fecha', async () => {
    await request(app).patch(`/api/projects/${project.id}`).set('Cookie', cookieFor(invitee)).send({ description: 'Nueva descripción' });
    const res = await request(app).get(`/api/projects/${project.id}/history`).set('Cookie', cookieFor(owner));
    expect(res.status).toBe(200);
    const actions = res.body.history.map((h) => h.action);
    expect(actions).toEqual(expect.arrayContaining(['project.created', 'member.invited', 'member.accepted', 'project.updated']));
    const upd = res.body.history.find((h) => h.action === 'project.updated');
    expect(upd.user.id).toBe(invitee.id);
    expect(upd.createdAt).toBeTruthy();
  });

  test('un no-miembro no puede leer el historial (404)', async () => {
    expect((await request(app).get(`/api/projects/${project.id}/history`).set('Cookie', cookieFor(outsider))).status).toBe(404);
  });
});
