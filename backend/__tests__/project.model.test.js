// Tests de modelo (SCRUM-22): Project + ProjectMember, contra la base de
// datos real (no en memoria) — verifican las tablas, la relación con
// usuarios, los roles y las restricciones definidas en el schema.
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

// Prisma 7 ya no lee DATABASE_URL automáticamente: hay que pasarle un
// adaptador explícito (ver backend/.agents/skills/prisma-database-setup).
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

describe('Modelo de datos: Project y ProjectMember (SCRUM-22)', () => {
  let userA;
  let userB;

  beforeAll(async () => {
    // Usuarios de prueba con email único por corrida, para no chocar con
    // datos reales ni con corridas anteriores.
    const suffix = Date.now();
    userA = await prisma.user.create({
      data: { email: `test-scrum22-a-${suffix}@example.com`, name: 'Test Owner' },
    });
    userB = await prisma.user.create({
      data: { email: `test-scrum22-b-${suffix}@example.com`, name: 'Test Member' },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
    await prisma.$disconnect();
  });

  test('crea un proyecto asociado a su usuario creador', async () => {
    const project = await prisma.project.create({
      data: { name: 'Proyecto de prueba', createdById: userA.id },
    });

    expect(project.id).toBeDefined();
    expect(project.createdById).toBe(userA.id);

    await prisma.project.delete({ where: { id: project.id } });
  });

  test('el creador queda como project_member con role OWNER y status ACCEPTED', async () => {
    const project = await prisma.project.create({
      data: {
        name: 'Proyecto con owner',
        createdById: userA.id,
        members: { create: { userId: userA.id, role: 'OWNER', status: 'ACCEPTED' } },
      },
      include: { members: true },
    });

    expect(project.members).toHaveLength(1);
    expect(project.members[0]).toMatchObject({ userId: userA.id, role: 'OWNER', status: 'ACCEPTED' });

    await prisma.project.delete({ where: { id: project.id } });
  });

  test('invitar a un colaborador crea una fila PENDING con el rol indicado', async () => {
    const project = await prisma.project.create({ data: { name: 'Proyecto colaborativo', createdById: userA.id } });

    const membership = await prisma.projectMember.create({
      data: { projectId: project.id, userId: userB.id, role: 'EDITOR' }, // status usa el default PENDING
    });

    expect(membership.status).toBe('PENDING');
    expect(membership.role).toBe('EDITOR');

    await prisma.project.delete({ where: { id: project.id } });
  });

  test('un mismo usuario no puede tener dos membresías en el mismo proyecto', async () => {
    const project = await prisma.project.create({ data: { name: 'Proyecto único', createdById: userA.id } });

    await prisma.projectMember.create({ data: { projectId: project.id, userId: userB.id, role: 'VIEWER' } });

    await expect(
      prisma.projectMember.create({ data: { projectId: project.id, userId: userB.id, role: 'EDITOR' } })
    ).rejects.toThrow();

    await prisma.project.delete({ where: { id: project.id } });
  });

  test('borrar un proyecto borra en cascada sus project_members', async () => {
    const project = await prisma.project.create({
      data: {
        name: 'Proyecto para borrar',
        createdById: userA.id,
        members: { create: { userId: userB.id, role: 'VIEWER' } },
      },
    });

    await prisma.project.delete({ where: { id: project.id } });

    const orphanMembers = await prisma.projectMember.findMany({ where: { projectId: project.id } });
    expect(orphanMembers).toHaveLength(0);
  });
});
