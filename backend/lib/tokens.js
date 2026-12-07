const jwt = require('jsonwebtoken');

/**
 * Tokens de sesión (Sprints 1-2).
 *  - Access token: JWT corto (15 min por defecto) en la cookie HttpOnly "token".
 *  - Refresh token: JWT largo (7 días) en la cookie HttpOnly "refresh_token",
 *    restringida a /api/auth para que no viaje en cada request. Se firma con
 *    otro secreto y lleva typ=refresh, así no sirve como access token.
 */
const ACCESS_COOKIE = 'token';
const REFRESH_COOKIE = 'refresh_token';

const accessSecret = () => process.env.JWT_SECRET || 'dev-secret';
const refreshSecret = () => process.env.JWT_REFRESH_SECRET || `${accessSecret()}-refresh`;
const accessTtl = () => process.env.ACCESS_TOKEN_TTL || '15m';
const refreshTtlDays = () => Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7;

function cookieBase() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' };
}

function signAccess(user) {
  return jwt.sign({ sub: user.id, username: user.email, role: user.role }, accessSecret(), { expiresIn: accessTtl() });
}

function signRefresh(user) {
  return jwt.sign({ sub: user.id, typ: 'refresh' }, refreshSecret(), { expiresIn: `${refreshTtlDays()}d` });
}

function issueSession(res, user) {
  const access = signAccess(user);
  const { exp } = jwt.decode(access);
  res.cookie(ACCESS_COOKIE, access, { ...cookieBase(), maxAge: exp * 1000 - Date.now() });
  res.cookie(REFRESH_COOKIE, signRefresh(user), {
    ...cookieBase(),
    path: '/api/auth',
    maxAge: refreshTtlDays() * 24 * 60 * 60 * 1000,
  });
}

function clearSession(res) {
  res.clearCookie(ACCESS_COOKIE);
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
}

function verifyAccess(token) {
  const payload = jwt.verify(token, accessSecret());
  if (payload.typ === 'refresh') throw new jwt.JsonWebTokenError('refresh token usado como access token');
  return payload;
}

function verifyRefresh(token) {
  const payload = jwt.verify(token, refreshSecret());
  if (payload.typ !== 'refresh') throw new jwt.JsonWebTokenError('no es un refresh token');
  return payload;
}

module.exports = { ACCESS_COOKIE, REFRESH_COOKIE, signAccess, signRefresh, issueSession, clearSession, verifyAccess, verifyRefresh };
