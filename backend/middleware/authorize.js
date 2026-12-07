/**
 * Middleware de autorización por rol (anti-bypass).
 * Debe usarse DESPUÉS de `authenticate`, que ya dejó el usuario decodificado
 * en req.user (incluido su rol, tomado del JWT firmado por el servidor).
 *
 * 401 vs 403:
 * - 401 = no hay identidad válida (lo maneja `authenticate`).
 * - 403 = la identidad es válida, pero el rol no alcanza para esta acción.
 *
 * La validación ocurre siempre acá, en el backend: el rol viene del JWT que
 * el propio servidor firmó al hacer login/SSO, así que un cliente no puede
 * "declarar" un rol distinto manipulando la request — cualquier token
 * alterado falla la verificación de firma en `authenticate` antes de llegar
 * a este middleware.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'No autenticado' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'No tienes permisos para esta acción' });
    }
    return next();
  };
}

module.exports = { requireRole };
