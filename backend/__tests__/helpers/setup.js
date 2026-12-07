// Cierra el pool de conexiones compartido al terminar cada archivo de tests
afterAll(async () => {
  const prisma = require('../../lib/prisma');
  await prisma.$disconnect();
});
