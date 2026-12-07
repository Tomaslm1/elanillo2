const prisma = require('./prisma');

/**
 * Historial de cambios / auditoría básica (Sprint 3): cada modificación
 * relevante de un proyecto queda registrada con user_id y timestamp.
 * Nunca debe romper la request principal: si falla, solo se loguea.
 */
async function logActivity(projectId, userId, action, detail = null) {
  try {
    await prisma.activityLog.create({ data: { projectId, userId: userId || null, action, detail } });
  } catch (err) {
    console.error('[activity] no se pudo registrar', action, err.message);
  }
}

module.exports = { logActivity };
