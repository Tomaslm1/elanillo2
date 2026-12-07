// Antes de toda la suite: deja listos los usuarios demo en la BD.
// Si no hay BD (ej: solo tests unitarios), avisa y sigue.
module.exports = async () => {
  // Protección: las pruebas crean y borran usuarios y proyectos, así que
  // NUNCA deben correr contra la BD real (Supabase). Solo contra una BD local
  // o la de GitHub Actions. Para forzarlo (no recomendado): ALLOW_REMOTE_TEST_DB=1
  const url = process.env.DATABASE_URL || '';
  const host = (url.match(/@([^:/?]+)/) || [])[1] || '';
  const isLocal = ['localhost', '127.0.0.1', 'postgres', 'db'].includes(host);
  if (url && !isLocal && process.env.ALLOW_REMOTE_TEST_DB !== '1') {
    throw new Error(
      `Las pruebas no se corren contra la BD real (${host}). Usa una BD local en DATABASE_URL ` +
        'o deja que GitHub Actions las corra en cada push.'
    );
  }
  if (process.env.SKIP_DB_SETUP === '1') return;
  const { seed } = require('../../prisma/seed');
  const prisma = require('../../lib/prisma');
  try {
    await seed();
  } catch (err) {
    console.warn('\n[globalSetup] No se pudieron crear los usuarios demo (¿hay conexión a la BD?):', err.message);
  } finally {
    await prisma.$disconnect();
  }
};
