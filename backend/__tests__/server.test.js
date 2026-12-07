// Pruebas funcionales de lo que necesita el despliegue en la nube: la API
// nunca se cachea, el health check revisa la BD y una ruta de API
// inexistente responde 404 en JSON (401 sin sesión).
require('dotenv').config({ quiet: true });
const request = require('supertest');
const app = require('../server');
const tokens = require('../lib/tokens');

const cookie = `token=${tokens.signAccess({ id: 'u-server', email: 'server@example.com', role: 'USER' })}`;

describe('Preparación para la nube', () => {
  test('health check: 200 con la BD conectada', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, db: 'ok' });
  });

  test('las respuestas de la API no se cachean (Cache-Control: no-store)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('una ruta de API inexistente: 401 sin sesión (no revela qué existe) y 404 en JSON con sesión', async () => {
    expect((await request(app).get('/api/no-existe')).status).toBe(401);
    const res = await request(app).get('/api/no-existe').set('Cookie', cookie);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Ruta no encontrada');
  });
});
