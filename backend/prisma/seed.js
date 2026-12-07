/**
 * Usuarios demo (los mismos que tenía el store en memoria). Los usan los
 * tests de login/autorización y sirven para probar la app en local.
 *   npm run db:seed
 */
require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');

const DEMO_USERS = [
  { email: 'test@example.com', name: 'Usuario Demo', password: 'password123', role: 'USER' },
  { email: 'admin@example.com', name: 'Admin Demo', password: 'adminpass123', role: 'ADMIN' },
];

async function seed() {
  for (const u of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    await prisma.user.upsert({
      where: { email: u.email },
      // Si el usuario demo ya existía, se le restaura contraseña/rol/proveedor
      update: { passwordHash, role: u.role, isActive: true, authProvider: 'LOCAL', providerId: null },
      create: { email: u.email, name: u.name, passwordHash, role: u.role },
    });
  }
}

if (require.main === module) {
  seed()
    .then(() => console.log('Usuarios demo listos:', DEMO_USERS.map((u) => u.email).join(', ')))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

module.exports = { seed, DEMO_USERS };
