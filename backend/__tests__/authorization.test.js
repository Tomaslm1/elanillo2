const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');

describe('Autorización por rol / anti-bypass', () => {
  test('GET /api/admin/ping sin token devuelve 401', async () => {
    const res = await request(app).get('/api/admin/ping');
    expect(res.status).toBe(401);
  });

  test('usuario autenticado sin rol ADMIN recibe 403 (no 401)', async () => {
    const agent = request.agent(app);
    await agent.post('/api/login').send({ username: 'test@example.com', password: 'password123' });

    const res = await agent.get('/api/admin/ping');
    expect(res.status).toBe(403);
  });

  test('usuario ADMIN autenticado recibe 200', async () => {
    const agent = request.agent(app);
    await agent.post('/api/login').send({ username: 'admin@example.com', password: 'adminpass123' });

    const res = await agent.get('/api/admin/ping');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'ADMIN' });
  });

  test('un token con rol falsificado (firmado con otra clave) es rechazado con 401, no con 403', async () => {
    // Simula a alguien manipulando la request directamente (sin pasar por el
    // frontend) e intentando "declararse" ADMIN. Al no estar firmado con el
    // secreto real del servidor, la verificación de firma falla antes de
    // llegar a revisar el rol.
    const forgedToken = jwt.sign(
      { sub: 999, username: 'atacante@example.com', role: 'ADMIN' },
      'clave-incorrecta',
      { expiresIn: '1h' }
    );

    const res = await request(app).get('/api/admin/ping').set('Cookie', [`token=${forgedToken}`]);
    expect(res.status).toBe(401);
  });
});
