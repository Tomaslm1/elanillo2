const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { asyncRouter } = require('../lib/asyncRouter');
const prisma = require('../lib/prisma');
const { authenticate } = require('../middleware/auth');
const tokens = require('../lib/tokens');
const { findByEmail, findById, createLocalUser, findOrCreateOAuthUser, touchLastLogin } = require('../store/userStore');

/**
 * EPIC 1 — Autenticación.
 * session: login, registro, logout, /me, refresh y recuperación de contraseña.
 *   Se monta en /api y en /api/auth (ej: /api/login y /api/auth/login).
 * google: SSO con Google (SCRUM-16), en /api/auth/google.
 */
const session = asyncRouter();
const google = asyncRouter();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const RESET_TTL_MIN = Number(process.env.RESET_TOKEN_TTL_MIN) || 30;
const FRONTEND_URL = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role, authProvider: user.authProvider };
}

// ─── Login / registro / sesión ──────────────────────────────────────────────

// Acepta "username" (como siempre) o "email" en el body.
session.post('/login', async (req, res) => {
  const { password } = req.body || {};
  const username = req.body?.username || req.body?.email;
  if (!username || !password) return res.status(400).json({ error: 'Faltan credenciales' });

  const user = await findByEmail(username);
  if (!user || !user.passwordHash || !user.isActive) return res.status(401).json({ error: 'Credenciales inválidas' });

  const match = await bcrypt.compare(String(password), user.passwordHash);
  if (!match) return res.status(401).json({ error: 'Credenciales inválidas' });

  tokens.issueSession(res, user);
  touchLastLogin(user.id);
  return res.json({ message: 'Autenticado', user: publicUser(user) });
});

// Registro (Sprint 1): email único y válido, contraseña hasheada con bcrypt.
// No inicia sesión: el frontend redirige al login tras el registro.
session.post('/register', async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Faltan email o contraseña' });
  if (!EMAIL_RE.test(String(email).trim())) return res.status(400).json({ error: 'El email no es válido' });
  if (String(password).length < MIN_PASSWORD) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` });
  }
  if (await findByEmail(email)) return res.status(409).json({ error: 'Ya existe una cuenta con ese email' });

  let user;
  try {
    user = await createLocalUser({ email, password: String(password), name: typeof name === 'string' ? name.trim() : '' });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Ya existe una cuenta con ese email' });
    throw err;
  }
  return res.status(201).json({ message: 'Cuenta creada', user: publicUser(user) });
});

session.post('/logout', (req, res) => {
  tokens.clearSession(res);
  return res.json({ message: 'Sesión cerrada' });
});

// Ruta protegida (SCRUM-13): payload del JWT + perfil desde la BD si existe.
session.get('/me', authenticate, async (req, res) => {
  const user = await findById(String(req.user.sub)).catch(() => null);
  return res.json({ user: req.user, profile: user ? publicUser(user) : null });
});

/**
 * Refresh (Sprint 2): con la cookie refresh_token válida emite un access
 * token nuevo (y rota el refresh). Refresh expirado, inválido o de un
 * usuario desactivado → 401.
 */
session.post('/refresh', async (req, res) => {
  const raw = req.cookies?.[tokens.REFRESH_COOKIE];
  if (!raw) return res.status(401).json({ error: 'No hay sesión para renovar' });

  let payload;
  try {
    payload = tokens.verifyRefresh(raw);
  } catch (err) {
    tokens.clearSession(res);
    return res.status(401).json({ error: err.name === 'TokenExpiredError' ? 'La sesión expiró, vuelve a iniciar sesión' : 'Sesión inválida' });
  }

  const user = await findById(String(payload.sub)).catch(() => null);
  if (!user || !user.isActive) {
    tokens.clearSession(res);
    return res.status(401).json({ error: 'Sesión inválida' });
  }
  tokens.issueSession(res, user);
  return res.json({ message: 'Sesión renovada', user: publicUser(user) });
});

// ─── Recuperación de contraseña (Sprint 2) ──────────────────────────────────

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

/**
 * Pide el reset. Siempre responde 200 con el mismo mensaje (no revela si el
 * email existe). Genera un token temporal de un solo uso que expira en
 * RESET_TOKEN_TTL_MIN minutos. Como el proyecto aún no tiene servicio de
 * correo, fuera de producción el link se devuelve en la respuesta y se
 * imprime en la consola del backend.
 */
session.post('/forgot-password', async (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email) return res.status(400).json({ error: 'Falta el email' });

  const generic = { message: 'Si el email está registrado, te enviamos las instrucciones para restablecer la contraseña.' };
  const user = await findByEmail(email);
  if (!user || !user.isActive) return res.json(generic);

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_TTL_MIN * 60 * 1000);
  await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt } });

  const resetUrl = `${FRONTEND_URL()}/reset-password?token=${token}`;
  if (process.env.NODE_ENV !== 'production') {
    console.log(`[reset-password] ${user.email} → ${resetUrl}`);
    return res.json({ ...generic, resetUrl, expiresAt });
  }
  return res.json(generic);
});

session.post('/reset-password', async (req, res) => {
  const { token, password } = req.body || {};
  if (!token || !password) return res.status(400).json({ error: 'Faltan el token o la nueva contraseña' });
  if (String(password).length < MIN_PASSWORD) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres` });
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(String(token)) } });
  if (!record || record.usedAt) return res.status(400).json({ error: 'El link de recuperación no es válido o ya se usó' });
  if (record.expiresAt < new Date()) return res.status(400).json({ error: 'El link de recuperación expiró, pide uno nuevo' });

  const passwordHash = await bcrypt.hash(String(password), 10);
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    // Se invalidan este y cualquier otro token pendiente del usuario
    prisma.passwordResetToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  return res.json({ message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
});

// ─── SSO con Google (SCRUM-16) ──────────────────────────────────────────────
/**
 * 1) GET /api/auth/google redirige al consentimiento de Google.
 *    Con ?redirect=1 (lo usa el frontend) al terminar se vuelve a la app en
 *    vez de responder JSON.
 * 2) GET /api/auth/google/callback intercambia el code por tokens, obtiene
 *    el perfil, crea o vincula el usuario local y emite nuestra propia
 *    sesión (igual que /api/login).
 */
const cookieOpts = (maxAge) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge });

google.get('/google', (req, res) => {
  const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const GOOGLE_CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3001/api/auth/google/callback';
  if (!GOOGLE_CLIENT_ID) {
    if (req.query.redirect) return res.redirect(`${FRONTEND_URL()}/login?error=${encodeURIComponent('El login con Google no está configurado')}`);
    return res.status(500).json({ error: 'SSO de Google no está configurado (falta GOOGLE_CLIENT_ID)' });
  }

  // "state" evita CSRF: se guarda en una cookie de corta duración y se
  // compara contra el que Google devuelve en el callback.
  const state = crypto.randomBytes(16).toString('hex');
  res.cookie('oauth_state', state, cookieOpts(5 * 60 * 1000));
  if (req.query.redirect) res.cookie('oauth_redirect', '1', cookieOpts(5 * 60 * 1000));

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_CALLBACK_URL,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

google.get('/google/callback', async (req, res) => {
  const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
  const GOOGLE_CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3001/api/auth/google/callback';
  const { code, state, error: googleError } = req.query;

  const toApp = Boolean(req.cookies?.oauth_redirect);
  res.clearCookie('oauth_redirect');
  // En modo app los errores vuelven al login del frontend con el mensaje
  const fail = (status, error) =>
    toApp ? res.redirect(`${FRONTEND_URL()}/login?error=${encodeURIComponent(error)}`) : res.status(status).json({ error });

  if (googleError) return fail(401, `SSO cancelado o rechazado por Google: ${googleError}`);
  if (!code) return fail(400, 'Falta el parámetro "code" en el callback de Google');

  const expectedState = req.cookies?.oauth_state;
  res.clearCookie('oauth_state');
  if (!expectedState || state !== expectedState) return fail(400, 'Estado de SSO inválido o expirado');
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return fail(500, 'SSO de Google no está configurado en el servidor');

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        code,
        redirect_uri: GOOGLE_CALLBACK_URL,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) return fail(401, 'No se pudo validar el code con Google');
    const tokenData = await tokenRes.json();

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) return fail(401, 'No se pudo obtener el perfil de Google');
    const profile = await profileRes.json();

    if (!profile.email || profile.email_verified === false) return fail(401, 'El email de la cuenta de Google no está verificado');

    const user = await findOrCreateOAuthUser({
      email: profile.email,
      name: profile.name,
      provider: 'GOOGLE',
      providerId: profile.sub,
    });

    tokens.issueSession(res, user);
    touchLastLogin(user.id);

    if (toApp) return res.redirect(`${FRONTEND_URL()}/projects`);
    return res.json({ message: 'Autenticado vía Google', user: publicUser(user) });
  } catch (err) {
    console.error('[SSO Google] fallo en el callback:', err);
    // Prisma lanza errores con code (P1001, P2002...) cuando falla la BD:
    // no es culpa de Google, así que lo decimos claro.
    if (err && (err.code || String(err.name || '').startsWith('Prisma'))) {
      return fail(500, 'No se pudo guardar la sesión: error de base de datos (revisa que Supabase esté activo)');
    }
    return fail(502, 'Error de comunicación con Google');
  }
});

module.exports = { session, google };
