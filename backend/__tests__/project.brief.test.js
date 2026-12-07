// Documento base del proyecto (enunciado del cliente): subir, leer, permisos
// por rol y quitarlo. Corre contra la BD local, igual que las demás
// pruebas funcionales.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const app = require('../server');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';
const cookieFor = (user) => `token=${jwt.sign({ sub: user.id, username: user.email, role: user.role }, JWT_SECRET, { expiresIn: '1h' })}`;

describe('Documento base del proyecto', () => {
  let owner, editor, viewer, outsider, project;
  const url = () => `/api/projects/${project.id}/brief`;
  const CONTENT = '# Caso Salud Familiar\n\n## 2 Usuarios\n\nCarolina cuida a su padre Jorge.';

  beforeAll(async () => {
    const s = Date.now();
    [owner, editor, viewer, outsider] = await Promise.all(
      ['owner', 'editor', 'viewer', 'outsider'].map((r) => prisma.user.create({ data: { email: `brief-${r}-${s}@example.com`, name: r } }))
    );
    project = await prisma.project.create({
      data: {
        name: 'Proyecto con documento base',
        createdById: owner.id,
        members: {
          create: [
            { userId: owner.id, role: 'OWNER', status: 'ACCEPTED' },
            { userId: editor.id, role: 'EDITOR', status: 'ACCEPTED' },
            { userId: viewer.id, role: 'VIEWER', status: 'ACCEPTED' },
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.project.delete({ where: { id: project.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, editor.id, viewer.id, outsider.id] } } });
  });

  test('sin documento, GET responde brief: null', async () => {
    const res = await request(app).get(url()).set('Cookie', cookieFor(owner));
    expect(res.status).toBe(200);
    expect(res.body.brief).toBeNull();
  });

  test('el editor lo sube y queda registrado en el historial', async () => {
    const res = await request(app).put(url()).set('Cookie', cookieFor(editor)).send({ name: 'caso.md', content: `  ${CONTENT}\n` });
    expect(res.status).toBe(200);
    expect(res.body.brief).toEqual({ name: 'caso.md', content: CONTENT });

    const log = await prisma.activityLog.findFirst({ where: { projectId: project.id, action: 'project.brief.updated' } });
    expect(log.detail).toMatchObject({ name: 'caso.md', length: CONTENT.length });
  });

  test('el lector lo puede leer y el detalle del proyecto informa nombre y largo', async () => {
    const res = await request(app).get(url()).set('Cookie', cookieFor(viewer));
    expect(res.status).toBe(200);
    expect(res.body.brief.content).toBe(CONTENT);

    const detail = await request(app).get(`/api/projects/${project.id}`).set('Cookie', cookieFor(viewer));
    expect(detail.body.project).toMatchObject({ briefName: 'caso.md', briefLength: CONTENT.length });
    expect(detail.body.project.brief).toBeUndefined();
  });

  test('el lector no puede subirlo ni quitarlo (403)', async () => {
    expect((await request(app).put(url()).set('Cookie', cookieFor(viewer)).send({ name: 'x.md', content: 'x' })).status).toBe(403);
    expect((await request(app).delete(url()).set('Cookie', cookieFor(viewer))).status).toBe(403);
  });

  test('alguien ajeno al proyecto recibe 404 y sin sesión 401', async () => {
    expect((await request(app).get(url()).set('Cookie', cookieFor(outsider))).status).toBe(404);
    expect((await request(app).put(url()).set('Cookie', cookieFor(outsider)).send({ name: 'x.md', content: 'x' })).status).toBe(404);
    expect((await request(app).get(url())).status).toBe(401);
  });

  test('rechaza un documento vacío (400) o demasiado largo (413)', async () => {
    expect((await request(app).put(url()).set('Cookie', cookieFor(owner)).send({ name: 'v.md', content: '   ' })).status).toBe(400);
    expect((await request(app).put(url()).set('Cookie', cookieFor(owner)).send({ name: 'v.md', content: 123 })).status).toBe(400);
    const big = 'a'.repeat(300001);
    expect((await request(app).put(url()).set('Cookie', cookieFor(owner)).send({ name: 'big.md', content: big })).status).toBe(413);
  });

  test('el dueño lo quita', async () => {
    expect((await request(app).delete(url()).set('Cookie', cookieFor(owner))).status).toBe(204);
    const res = await request(app).get(url()).set('Cookie', cookieFor(owner));
    expect(res.body.brief).toBeNull();
  });
});
