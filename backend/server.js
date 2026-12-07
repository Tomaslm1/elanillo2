require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { authenticate } = require('./middleware/auth');
const { requireRole } = require('./middleware/authorize');
const { requireProjectRole } = require('./middleware/projectAuthorize');
const { wrap } = require('./lib/asyncRouter');
const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const ideatorRoutes = require('./routes/ideator');
const prisma = require('./lib/prisma');
const ai = require('./services/ai');

const app = express();
// En la nube (Render) la app corre detrás de un proxy HTTPS: así Express
// reconoce la conexión como segura y las cookies `secure` funcionan.
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Las respuestas de la API dependen de la sesión: nunca se cachean en
// proxies/CDN (si no, un usuario podría recibir datos de otro).
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Verificación de estado (la usa Render para saber si el servicio está sano)
app.get('/api/health', async (req, res) => {
  let db = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (_) {
    db = 'error';
  }
  const ok = db === 'ok';
  return res.status(ok ? 200 : 503).json({ ok, db, ai: ai.isConfigured() ? 'configured' : 'missing', uptimeSec: Math.round(process.uptime()) });
});

// EPIC 1 — Autenticación. Las rutas de sesión responden en /api/* (como
// siempre: /api/login, /api/me) y también en /api/auth/* (/api/auth/login…).
app.use('/api', authRoutes.session);
app.use('/api/auth', authRoutes.session);
app.use('/api/auth', authRoutes.google);

// Ruta de ejemplo protegida por rol (anti-bypass, SCRUM-19): solo ADMIN.
app.get('/api/admin/ping', authenticate, requireRole('ADMIN'), (req, res) => {
  return res.json({ message: 'pong', role: req.user.role });
});

/**
 * SCRUM-25 — Rutas de ejemplo para autorización por proyecto (las usan los
 * tests de bypass). Las rutas reales de proyectos usan el mismo middleware.
 */
app.get(
  '/api/projects/:projectId/ping',
  authenticate,
  wrap(requireProjectRole('OWNER', 'EDITOR', 'VIEWER')),
  (req, res) => res.json({ message: 'pong', role: req.projectMembership.role })
);
app.delete('/api/projects/:projectId/ping', authenticate, wrap(requireProjectRole('OWNER')), (req, res) =>
  res.json({ message: 'acción de solo-OWNER ejecutada (simulada)' })
);

// EPIC 2 (proyectos/colaboración) e Ideator (etapas + IA, EPICs 3-8)
app.use('/api', projectRoutes);
app.use('/api', ideatorRoutes);

// Ruta de API inexistente → 404 en JSON (no el index.html del frontend)
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

// En producción el mismo servidor entrega el frontend compilado
// (frontend/dist): una sola URL, sin CORS y con cookies del mismo origen.
const FRONTEND_DIST = process.env.FRONTEND_DIST || path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(path.join(FRONTEND_DIST, 'index.html'))) {
  app.use(express.static(FRONTEND_DIST, { index: false, maxAge: '1h' }));
  // Rutas del SPA (/projects/123/stage/MVP…) → index.html
  app.get('*', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(FRONTEND_DIST, 'index.html')));
}

// Manejador central de errores: cualquier excepción no controlada en una
// ruta termina acá en vez de dejar la request colgada.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El contenido es demasiado grande' });
  console.error('[error]', req.method, req.originalUrl, err);
  return res.status(500).json({ error: 'Error interno del servidor' });
});

// Start server si se ejecuta directamente
if (require.main === module) {
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => console.log(`Ideator escuchando en el puerto ${PORT} (${process.env.NODE_ENV || 'development'})`));
}

module.exports = app;
