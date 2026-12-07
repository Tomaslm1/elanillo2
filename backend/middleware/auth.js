const { verifyAccess, ACCESS_COOKIE } = require('../lib/tokens');

/**
 * Middleware de autenticación (SCRUM-13).
 * Lee el JWT desde la cookie HttpOnly "token" (seteada en /api/login).
 * - Sin token o token inválido/expirado -> 401.
 * - Token válido -> decodifica el payload y lo inyecta en req.user, luego next().
 * El frontend, al recibir 401 con code TOKEN_EXPIRED, llama a
 * POST /api/auth/refresh y reintenta.
 */
function authenticate(req, res, next) {
  const token = req.cookies?.[ACCESS_COOKIE];

  if (!token) {
    return res.status(401).json({ error: 'No autenticado' });
  }

  try {
    req.user = verifyAccess(token);
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'La sesión expiró', code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ error: 'Token inválido' });
  }
}

module.exports = { authenticate };
