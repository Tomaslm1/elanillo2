const { asyncRouter } = require('../lib/asyncRouter');
const prisma = require('../lib/prisma');
const { authenticate } = require('../middleware/auth');
const { requireProjectRole } = require('../middleware/projectAuthorize');
const { findByEmail } = require('../store/userStore');
const { logActivity } = require('../lib/activity');
const { STAGE_KEYS } = require('../ideator/stages');

/**
 * EPIC 2 — Gestión de proyectos y colaboración.
 * Todas las rutas requieren sesión. Las que llevan :projectId pasan además
 * por requireProjectRole (SCRUM-25), que responde 404 si no eres miembro
 * ACCEPTED y 403 si tu rol no alcanza.
 */
const router = asyncRouter();
router.use(authenticate);

const INVITABLE_ROLES = ['EDITOR', 'VIEWER'];

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

// Lista los proyectos donde soy miembro aceptado, con mi rol y avance.
router.get('/projects', async (req, res) => {
  const memberships = await prisma.projectMember.findMany({
    where: { userId: req.user.sub, status: 'ACCEPTED' },
    include: {
      project: { include: { states: { select: { status: true } } } },
    },
    orderBy: { project: { updatedAt: 'desc' } },
  });

  return res.json({
    projects: memberships.map(({ role, project }) => ({
      id: project.id,
      name: project.name,
      description: project.description,
      isPrivate: project.isPrivate,
      myRole: role,
      updatedAt: project.updatedAt,
      progress: { approved: project.states.filter((s) => s.status === 'APPROVED').length, total: STAGE_KEYS.length },
    })),
  });
});

// Crea un proyecto; el creador queda como OWNER aceptado (ver SCRUM-22).
router.post('/projects', async (req, res) => {
  const name = cleanText(req.body?.name, 120);
  const description = cleanText(req.body?.description, 2000) || null;
  if (!name) return res.status(400).json({ error: 'El proyecto necesita un nombre' });

  const project = await prisma.project.create({
    data: {
      name,
      description,
      createdById: req.user.sub,
      members: { create: { userId: req.user.sub, role: 'OWNER', status: 'ACCEPTED', respondedAt: new Date() } },
    },
  });

  await logActivity(project.id, req.user.sub, 'project.created', { name });
  return res.status(201).json({ project: { ...project, myRole: 'OWNER' } });
});

router.get('/projects/:projectId', requireProjectRole('OWNER', 'EDITOR', 'VIEWER'), async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.projectId },
    include: {
      members: {
        include: { user: { select: { id: true, email: true, name: true } } },
        orderBy: { invitedAt: 'asc' },
      },
    },
  });

  return res.json({
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      isPrivate: project.isPrivate,
      briefName: project.briefName,
      briefLength: project.brief ? project.brief.length : 0,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      myRole: req.projectMembership.role,
      members: project.members.map((m) => ({
        id: m.id,
        role: m.role,
        status: m.status,
        user: m.user,
      })),
    },
  });
});

/**
 * Documento base del proyecto (enunciado del cliente). Es texto plano o
 * Markdown: el frontend extrae el texto de los PDF antes de enviarlo. La IA lo
 * recibe en todas las etapas, en la revisión de consistencia y al generar los
 * documentos finales.
 */
const MAX_BRIEF_LENGTH = 300000;

router.get('/projects/:projectId/brief', requireProjectRole('OWNER', 'EDITOR', 'VIEWER'), async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.projectId },
    select: { brief: true, briefName: true },
  });
  return res.json({ brief: project.brief ? { name: project.briefName, content: project.brief } : null });
});

router.put('/projects/:projectId/brief', requireProjectRole('OWNER', 'EDITOR'), async (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.replace(/\u0000/g, '').trim() : '';
  const name = cleanText(req.body?.name, 200) || 'documento-base.md';
  if (!content) return res.status(400).json({ error: 'El documento base está vacío' });
  if (content.length > MAX_BRIEF_LENGTH) {
    return res.status(413).json({ error: `El documento base es muy largo (máximo ${MAX_BRIEF_LENGTH.toLocaleString('es-CL')} caracteres)` });
  }

  await prisma.project.update({ where: { id: req.params.projectId }, data: { brief: content, briefName: name } });
  await logActivity(req.params.projectId, req.user.sub, 'project.brief.updated', { name, length: content.length });
  return res.json({ brief: { name, content } });
});

router.delete('/projects/:projectId/brief', requireProjectRole('OWNER', 'EDITOR'), async (req, res) => {
  await prisma.project.update({ where: { id: req.params.projectId }, data: { brief: null, briefName: null } });
  await logActivity(req.params.projectId, req.user.sub, 'project.brief.removed');
  return res.status(204).end();
});

router.patch('/projects/:projectId', requireProjectRole('OWNER', 'EDITOR'), async (req, res) => {
  const data = {};
  if (req.body?.name !== undefined) {
    data.name = cleanText(req.body.name, 120);
    if (!data.name) return res.status(400).json({ error: 'El nombre no puede quedar vacío' });
  }
  if (req.body?.description !== undefined) data.description = cleanText(req.body.description, 2000) || null;

  const project = await prisma.project.update({ where: { id: req.params.projectId }, data });
  await logActivity(project.id, req.user.sub, 'project.updated', data);
  return res.json({ project });
});

router.delete('/projects/:projectId', requireProjectRole('OWNER'), async (req, res) => {
  await prisma.project.delete({ where: { id: req.params.projectId } });
  return res.status(204).end();
});

/**
 * SCRUM-24 — Invitar colaborador por email. Solo OWNER.
 * La persona tiene que tener cuenta en Ideator; queda PENDING hasta que acepte.
 */
async function inviteHandler(req, res) {
  const email = cleanText(req.body?.email, 200);
  const role = String(req.body?.role || 'EDITOR').toUpperCase();

  if (!email) return res.status(400).json({ error: 'Falta el email' });
  if (!INVITABLE_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Rol inválido (usa EDITOR o VIEWER)' });
  }

  const user = await findByEmail(email);
  if (!user) return res.status(404).json({ error: 'No hay ningún usuario registrado con ese email' });

  const existing = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId: req.params.projectId, userId: user.id } },
  });
  if (existing) return res.status(409).json({ error: 'Esa persona ya es miembro o ya tiene una invitación' });

  let membership;
  try {
    membership = await prisma.projectMember.create({ data: { projectId: req.params.projectId, userId: user.id, role } });
  } catch (err) {
    // Dos invitaciones simultáneas al mismo usuario: gana una, la otra es 409
    if (err.code === 'P2002') return res.status(409).json({ error: 'Esa persona ya es miembro o ya tiene una invitación' });
    throw err;
  }
  await logActivity(req.params.projectId, req.user.sub, 'member.invited', { email: user.email, role });

  return res.status(201).json({
    member: { id: membership.id, role, status: membership.status, user: { id: user.id, email: user.email, name: user.name } },
  });
}

// Mismo endpoint en las dos rutas: /members (REST) e /invite (nombre del backlog)
router.post('/projects/:projectId/members', requireProjectRole('OWNER'), inviteHandler);
router.post('/projects/:projectId/invite', requireProjectRole('OWNER'), inviteHandler);

router.delete('/projects/:projectId/members/:memberId', requireProjectRole('OWNER'), async (req, res) => {
  const member = await prisma.projectMember.findUnique({ where: { id: req.params.memberId } });
  if (!member || member.projectId !== req.params.projectId) {
    return res.status(404).json({ error: 'Miembro no encontrado' });
  }
  if (member.role === 'OWNER') return res.status(400).json({ error: 'No se puede quitar al dueño del proyecto' });

  await prisma.projectMember.delete({ where: { id: member.id } });
  await logActivity(req.params.projectId, req.user.sub, 'member.removed', { userId: member.userId });
  return res.status(204).end();
});

// Invitaciones pendientes que me hicieron a mí.
router.get('/invitations', async (req, res) => {
  const invitations = await prisma.projectMember.findMany({
    where: { userId: req.user.sub, status: 'PENDING' },
    include: {
      project: {
        select: { id: true, name: true, description: true, createdBy: { select: { name: true, email: true } } },
      },
    },
    orderBy: { invitedAt: 'desc' },
  });

  return res.json({
    invitations: invitations.map((i) => ({ id: i.id, role: i.role, invitedAt: i.invitedAt, project: i.project })),
  });
});

async function findMyPendingInvitation(req, res) {
  const invitation = await prisma.projectMember.findUnique({ where: { id: req.params.invitationId } });
  if (!invitation || invitation.userId !== req.user.sub || invitation.status !== 'PENDING') {
    res.status(404).json({ error: 'Invitación no encontrada' });
    return null;
  }
  return invitation;
}

router.post('/invitations/:invitationId/accept', async (req, res) => {
  const invitation = await findMyPendingInvitation(req, res);
  if (!invitation) return undefined;

  const updated = await prisma.projectMember.update({
    where: { id: invitation.id },
    data: { status: 'ACCEPTED', respondedAt: new Date() },
  });
  await logActivity(invitation.projectId, req.user.sub, 'member.accepted', { role: invitation.role });
  return res.json({ membership: updated });
});

router.post('/invitations/:invitationId/decline', async (req, res) => {
  const invitation = await findMyPendingInvitation(req, res);
  if (!invitation) return undefined;

  await prisma.projectMember.delete({ where: { id: invitation.id } });
  await logActivity(invitation.projectId, req.user.sub, 'member.declined', {});
  return res.status(204).end();
});

module.exports = router;
