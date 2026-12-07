import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // `npx prisma db seed` → crea los usuarios demo (test@example.com, admin@example.com)
    seed: 'node prisma/seed.js',
  },
  datasource: {
    // DATABASE_URL: conexión pooled (Supabase pooler) — la usa la app en runtime.
    url: env('DATABASE_URL'),
    // DIRECT_DATABASE_URL: conexión directa a Postgres (sin pooler) — la
    // necesita Prisma Migrate para aplicar cambios de esquema. Ver
    // backend/.agents/skills/prisma-upgrade-v7/references/prisma-config.md
    directUrl: env('DIRECT_DATABASE_URL'),
  },
});
