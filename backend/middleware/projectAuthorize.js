// Cliente Prisma compartido (lib/prisma.js), con el driver adapter de Prisma 7.
const prisma = require('../lib/prisma');

/**
 * SCRUM-25 — Autorización por proyecto.
 *
 * A diferencia de requireRole (SCRUM-19), que mira el rol GLOBAL del
 * usuario (guardado en el JWT: ADMIN/USER), este middleware mira su rol
 * DENTRO de un proyecto específico, consultando la tabla project_members.
 * Lee el id del proyecto desde req.params.projectId, así que solo sirve
 * para rutas con la forma /api/projects/:projectId/... .
 *
 * Reglas (definidas en la tarjeta SCRUM-25):
 *  - Si el usuario no tiene ninguna fila en project_members para ese
 *    proyecto (no es miembro — incluyendo el caso de que el proyecto ni
 *    siquiera exista), o su invitación sigue en estado PENDING (todavía no
 *    la acepta), respondemos 404. A propósito NO distinguimos "el proyecto
 *    no existe" de "existe pero no tienes acceso": así alguien que prueba
 *    ids al azar (o cambia el de la URL) no puede saber cuáles son válidos
 *    ("no depende de IDs expuestos en frontend").
 *  - Si SÍ es miembro con status ACCEPTED pero su rol no está entre los
 *    permitidos para esta ruta → 403 (identidad válida, permiso insuficiente).
 *  - Requiere que `authenticate` haya corrido antes en la misma ruta (usa
 *    req.user.sub, el id de usuario que va firmado en el JWT).
 */
function requireProjectRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'No autenticado' });

    const { projectId } = req.params;
    if (!projectId) {
      return res.status(400).json({ error: 'Falta projectId en la ruta' });
    }

    try {
      const membership = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId: req.user.sub } },
      });

      if (!membership || membership.status !== 'ACCEPTED') {
        return res.status(404).json({ error: 'Proyecto no encontrado' });
      }

      if (!allowedRoles.includes(membership.role)) {
        return res.status(403).json({ error: 'No tienes permisos para esta acción en este proyecto' });
      }

      req.projectMembership = membership;
      return next();
    } catch (err) {
      return res.status(500).json({ error: 'Error verificando permisos del proyecto' });
    }
  };
}

module.exports = { requireProjectRole };
