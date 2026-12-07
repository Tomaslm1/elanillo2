const request = require('supertest');

const ORIGINAL_ENV = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...ORIGINAL_ENV,
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_CALLBACK_URL: 'http://localhost:3001/api/auth/google/callback',
  };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  jest.restoreAllMocks();
});

afterAll(async () => {
  // Limpieza: el usuario creado por SSO y el vínculo con Google del usuario demo
  jest.resetModules();
  const prisma = require('../lib/prisma');
  await prisma.user.deleteMany({ where: { email: 'nueva@example.com' } });
  await prisma.user.updateMany({ where: { email: 'test@example.com' }, data: { authProvider: 'LOCAL', providerId: null } });
  await prisma.$disconnect();
});

function extractCookieValue(setCookieHeader, name) {
  const cookie = setCookieHeader.find((c) => c.startsWith(`${name}=`));
  return cookie.split(';')[0].split('=')[1];
}

describe('SSO con Google (SCRUM-16)', () => {
  test('GET /api/auth/google redirige a Google y setea cookie de estado', async () => {
    const app = require('../server');
    const res = await request(app).get('/api/auth/google');

    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(res.headers.location).toContain('client_id=test-client-id');
    expect(res.headers['set-cookie'].some((c) => c.startsWith('oauth_state='))).toBe(true);
  });

  test('GET /api/auth/google/callback con error de Google devuelve 401', async () => {
    const app = require('../server');
    const res = await request(app).get('/api/auth/google/callback').query({ error: 'access_denied' });
    expect(res.status).toBe(401);
  });

  test('GET /api/auth/google/callback sin "code" devuelve 400', async () => {
    const app = require('../server');
    const res = await request(app).get('/api/auth/google/callback').query({ state: 'x' });
    expect(res.status).toBe(400);
  });

  test('GET /api/auth/google/callback con "state" inválido devuelve 400', async () => {
    const app = require('../server');
    const agent = request.agent(app);

    // Primero pedimos /api/auth/google para tener una cookie real de estado
    await agent.get('/api/auth/google');

    const res = await agent
      .get('/api/auth/google/callback')
      .query({ code: 'abc', state: 'estado-incorrecto' });
    expect(res.status).toBe(400);
  });

  test('login exitoso vía Google crea el usuario, emite cookie propia y responde 200', async () => {
    const app = require('../server');
    const agent = request.agent(app);

    const startRes = await agent.get('/api/auth/google');
    const stateCookie = extractCookieValue(startRes.headers['set-cookie'], 'oauth_state');

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'fake-access-token' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          sub: 'google-999',
          email: 'nueva@example.com',
          email_verified: true,
          name: 'Usuaria Google',
        }),
      });

    const callbackRes = await agent
      .get('/api/auth/google/callback')
      .query({ code: 'valid-code', state: stateCookie });

    expect(callbackRes.status).toBe(200);
    expect(callbackRes.body.user).toMatchObject({ email: 'nueva@example.com', authProvider: 'GOOGLE' });
    expect(callbackRes.headers['set-cookie'].some((c) => c.startsWith('token='))).toBe(true);

    // El token propio emitido tras el SSO debe servir para la ruta protegida
    const meRes = await agent.get('/api/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user).toMatchObject({ username: 'nueva@example.com' });
  });

  test('vincula la cuenta de Google a un usuario local existente con el mismo email', async () => {
    const app = require('../server');
    const agent = request.agent(app);

    const startRes = await agent.get('/api/auth/google');
    const stateCookie = extractCookieValue(startRes.headers['set-cookie'], 'oauth_state');

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'fake-access-token' }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          sub: 'google-1',
          email: 'test@example.com', // mismo email del usuario demo LOCAL (id 1)
          email_verified: true,
          name: 'Usuario Demo',
        }),
      });

    const callbackRes = await agent
      .get('/api/auth/google/callback')
      .query({ code: 'valid-code', state: stateCookie });

    expect(callbackRes.status).toBe(200);
    // se vinculó al usuario demo existente, no creó un usuario nuevo
    const prisma = require('../lib/prisma');
    const demo = await prisma.user.findUnique({ where: { email: 'test@example.com' } });
    expect(callbackRes.body.user.id).toBe(demo.id);
  });
});
