const request = require('supertest');
const app = require('../server');

describe('Middleware de autenticación (SCRUM-13)', () => {
  test('GET /api/me sin token devuelve 401', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('GET /api/me con token inválido devuelve 401', async () => {
    const res = await request(app).get('/api/me').set('Cookie', ['token=token-invalido']);
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  test('GET /api/me con token válido devuelve 200 e inyecta el usuario en el request', async () => {
    const agent = request.agent(app);

    const loginRes = await agent
      .post('/api/login')
      .send({ username: 'test@example.com', password: 'password123' });
    expect(loginRes.status).toBe(200);

    const meRes = await agent.get('/api/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user).toMatchObject({ username: 'test@example.com' });
  });
});
