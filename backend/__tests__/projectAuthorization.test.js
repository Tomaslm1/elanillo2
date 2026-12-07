// Tests de autorización por proyecto (SCRUM-25), contra la base de datos
// real: verifican que acceder a un proyecto ajeno responda 403/404 según
// corresponda, y que no se pueda hacer bypass manipulando el projectId de
// la URL.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const app = require('../server');

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';

// Firma un JWT válido para un usuario real de la DB, igual a como lo hace
// issueAuthCookie() en server.js, para poder mandarlo como cookie "token".
function cookieFor(user) {
  const token = jwt.sign({ sub: user.id, username: user.email, role: user.role }, JWT_SECRET, {
    expiresIn: '1h',
  });
  return `token=${token}`;
}

describe('Autorización por proyecto (SCRUM-25)', () => {
  let owner, editor, viewerPendiente, outsider, project;

  beforeAll(async () => {
    const suffix = Date.now();
    [owner, editor, viewerPendiente, outsider] = await Promise.all([
      prisma.user.create({ data: { email: `scrum25-owner-${suffix}@example.com`, name: 'Owner' } }),
      prisma.user.create({ data: { email: `scrum25-editor-${suffix}@example.com`, name: 'Editor' } }),
      prisma.user.create({ data: { email: `scrum25-viewer-${suffix}@example.com`, name: 'Viewer Pendiente' } }),
      prisma.user.create({ data: { email: `scrum25-outsider-${suffix}@example.com`, name: 'Outsider' } }),
    ]);

    project = await prisma.project.create({
      data: {
        name: 'Proyecto SCRUM-25',
        createdById: owner.id,
        members: {
          create: [
            { userId: owner.id, role: 'OWNER', status: 'ACCEPTED' },
            { userId: editor.id, role: 'EDITOR', status: 'ACCEPTED' },
            { userId: viewerPendiente.id, role: 'VIEWER', status: 'PENDING' }, // invitado, no ha aceptado
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.project.delete({ where: { id: project.id } }).catch(() => {});
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, editor.id, viewerPendiente.id, outsider.id] } },
    });
    await prisma.$disconnect();
  });

  test('sin cookie de sesión devuelve 401 (no autenticado)', async () => {
    const res = await request(app).get(`/api/projects/${project.id}/ping`);
    expect(res.status).toBe(401);
  });

  test('un miembro ACCEPTED con rol permitido puede acceder (200)', async () => {
    const res = await request(app).get(`/api/projects/${project.id}/ping`).set('Cookie', cookieFor(editor));
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('EDITOR');
  });

  test('un usuario sin ninguna relación con el proyecto recibe 404 (no 403)', async () => {
    const res = await request(app).get(`/api/projects/${project.id}/ping`).set('Cookie', cookieFor(outsider));
    expect(res.status).toBe(404);
  });

  test('un miembro invitado en estado PENDING todavía no tiene acceso (404)', async () => {
    const res = await request(app)
      .get(`/api/projects/${project.id}/ping`)
      .set('Cookie', cookieFor(viewerPendiente));
    expect(res.status).toBe(404);
  });

  test('un proyecto que no existe en absoluto también devuelve 404 (no revela si existe)', async () => {
    const res = await request(app)
      .get('/api/projects/00000000-0000-0000-0000-000000000000/ping')
      .set('Cookie', cookieFor(owner));
    expect(res.status).toBe(404);
  });

  test('un miembro ACCEPTED pero con rol insuficiente recibe 403 (no 404)', async () => {
    // EDITOR intentando una acción restringida a OWNER.
    const res = await request(app).delete(`/api/projects/${project.id}/ping`).set('Cookie', cookieFor(editor));
    expect(res.status).toBe(403);
  });

  test('el OWNER sí puede ejecutar la acción restringida a OWNER (200)', async () => {
    const res = await request(app).delete(`/api/projects/${project.id}/ping`).set('Cookie', cookieFor(owner));
    expect(res.status).toBe(200);
  });

  test('bypass: cambiar el projectId de la URL a un proyecto ajeno no da acceso', async () => {
    // Segundo proyecto que pertenece solo a "outsider". "editor" (miembro
    // del primer proyecto) no debería poder verlo con solo cambiar el id.
    const otroProyecto = await prisma.project.create({
      data: {
        name: 'Proyecto de outsider',
        createdById: outsider.id,
        members: { create: { userId: outsider.id, role: 'OWNER', status: 'ACCEPTED' } },
      },
    });

    const res = await request(app)
      .get(`/api/projects/${otroProyecto.id}/ping`)
      .set('Cookie', cookieFor(editor));
    expect(res.status).toBe(404);

    await prisma.project.delete({ where: { id: otroProyecto.id } });
  });
});
