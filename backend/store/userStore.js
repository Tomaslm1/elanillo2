const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');

/**
 * Store de usuarios sobre la BD real (tabla `users` vía Prisma).
 * Reemplaza al store en memoria que se usó mientras no funcionaba la
 * conexión a Supabase. Mantiene los mismos nombres de funciones para que las
 * rutas no cambien; la única diferencia es que ahora todas son async.
 */

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function findByEmail(email) {
  return prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
}

async function findById(id) {
  return prisma.user.findUnique({ where: { id } });
}

/** Crea un usuario con login local (email + contraseña). */
async function createLocalUser({ email, password, name }) {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.create({
    data: {
      email: normalizeEmail(email),
      name: name || normalizeEmail(email),
      passwordHash,
      authProvider: 'LOCAL',
    },
  });
}

/**
 * Busca un usuario por email; si existe lo vincula al proveedor OAuth (solo
 * si aún no estaba vinculado a otro proveedor), y si no existe lo crea con
 * rol USER por defecto. Así un mismo email puede entrar por login local o
 * por SSO y es la misma cuenta.
 */
async function findOrCreateOAuthUser({ email, name, provider, providerId }) {
  const user = await findByEmail(email);

  if (user) {
    if (user.authProvider === 'LOCAL' && !user.providerId) {
      return prisma.user.update({
        where: { id: user.id },
        data: { authProvider: provider, providerId, emailVerified: true },
      });
    }
    return user;
  }

  return prisma.user.create({
    data: {
      email: normalizeEmail(email),
      name: name || normalizeEmail(email),
      passwordHash: null,
      authProvider: provider,
      providerId,
      emailVerified: true,
    },
  });
}

async function touchLastLogin(id) {
  return prisma.user.update({ where: { id }, data: { lastLoginAt: new Date() } }).catch(() => null);
}

module.exports = { findByEmail, findById, createLocalUser, findOrCreateOAuthUser, touchLastLogin, normalizeEmail };
