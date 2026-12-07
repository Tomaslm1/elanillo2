require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

/**
 * Cliente Prisma compartido por toda la app.
 * Prisma 7 requiere un driver adapter explícito (ya no basta con
 * `new PrismaClient()`). Tenerlo en un solo módulo evita abrir un pool de
 * conexiones nuevo por cada archivo que lo usa, y permite mockearlo en los
 * tests con jest.mock('../lib/prisma').
 */
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

module.exports = prisma;
