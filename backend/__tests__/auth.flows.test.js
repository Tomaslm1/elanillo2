// Registro, refresh token / expiración y recuperación de contraseña
// (Sprints 1-2), contra la BD.
require('dotenv').config({ quiet: true });
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');
const prisma = require('../lib/prisma');
const tokens = require('../lib/tokens');

const suffix = Date.now();
const email = `auth-flow-${suffix}@example.com`;

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: `auth-flow-${suffix}` } } });
});

const cookieValue = (res, name) => {
  const c = (res.headers['set-cookie'] || []).find((x) => x.startsWith(`${name}=`));
  return c ? c.split(';')[0].split('=')[1] : null;
};

describe('Registro (POST /auth/register)', () => {
  test('crea el usuario (201) con password hasheada y sin devolverla', async () => {
    const res = await request(app).post('/api/auth/register').send({ email, password: 'segura123', name: 'Ana' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email, name: 'Ana', role: 'USER' });
    expect(res.body.user.passwordHash).toBeUndefined();

    const db = await prisma.user.findUnique({ where: { email } });
    expect(db.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt
  });

  test('email duplicado → 409 (sin importar mayúsculas)', async () => {
    const res = await request(app).post('/api/register').send({ email: email.toUpperCase(), password: 'segura123' });
    expect(res.status).toBe(409);
  });

  test('email inválido o contraseña corta → 400', async () => {
    expect((await request(app).post('/api/auth/register').send({ email: 'no-es-email', password: 'segura123' })).status).toBe(400);
    expect((await request(app).post('/api/auth/register').send({ email: `auth-flow-${suffix}-b@example.com`, password: '123' })).status).toBe(400);
  });
});

describe('Login (POST /auth/login)', () => {
  test('credenciales válidas → 200 con JWT con expiración en cookie HttpOnly', async () => {
    const res = await request(app).post('/api/auth/login').send({ email, password: 'segura123' });
    expect(res.status).toBe(200);
    const raw = res.headers['set-cookie'].find((c) => c.startsWith('token='));
    expect(raw).toMatch(/HttpOnly/);
    const payload = jwt.decode(cookieValue(res, 'token'));
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  test('contraseña incorrecta o usuario inexistente → 401', async () => {
    expect((await request(app).post('/api/auth/login').send({ email, password: 'otra-clave' })).status).toBe(401);
    expect((await request(app).post('/api/login').send({ username: 'nadie@example.com', password: 'x' })).status).toBe(401);
  });
});

describe('Refresh token / expiración de sesión', () => {
  test('el refresh emite un access token nuevo y válido', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email, password: 'segura123' });
    const res = await agent.post('/api/auth/refresh');
    expect(res.status).toBe(200);
    expect(cookieValue(res, 'token')).toBeTruthy();
    expect((await agent.get('/api/me')).status).toBe(200);
  });

  test('access token expirado → 401 con code TOKEN_EXPIRED', async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    const expired = jwt.sign({ sub: user.id, username: email, role: 'USER' }, process.env.JWT_SECRET || 'dev-secret', { expiresIn: -10 });
    const res = await request(app).get('/api/me').set('Cookie', [`token=${expired}`]);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  test('refresh token expirado → 401', async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    const secret = process.env.JWT_REFRESH_SECRET || `${process.env.JWT_SECRET || 'dev-secret'}-refresh`;
    const expired = jwt.sign({ sub: user.id, typ: 'refresh' }, secret, { expiresIn: -10 });
    const res = await request(app).post('/api/auth/refresh').set('Cookie', [`refresh_token=${expired}`]);
    expect(res.status).toBe(401);
  });

  test('sin refresh token → 401; un refresh token no sirve como access token', async () => {
    expect((await request(app).post('/api/auth/refresh')).status).toBe(401);
    const user = await prisma.user.findUnique({ where: { email } });
    const refresh = tokens.signRefresh(user);
    expect((await request(app).get('/api/me').set('Cookie', [`token=${refresh}`])).status).toBe(401);
  });
});

describe('Recuperación de contraseña', () => {
  const tokenFrom = (res) => new URL(res.body.resetUrl).searchParams.get('token');

  test('flujo completo: pedir reset → cambiar contraseña → login con la nueva', async () => {
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(200);
    expect(forgot.body.resetUrl).toBeTruthy();

    const token = tokenFrom(forgot);
    const reset = await request(app).post('/api/auth/reset-password').send({ token, password: 'nueva-clave-1' });
    expect(reset.status).toBe(200);

    expect((await request(app).post('/api/auth/login').send({ email, password: 'nueva-clave-1' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email, password: 'segura123' })).status).toBe(401);

    // el token es de un solo uso
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'otra-clave-2' })).status).toBe(400);
  });

  test('token expirado → 400', async () => {
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email });
    await prisma.passwordResetToken.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await request(app).post('/api/auth/reset-password').send({ token: tokenFrom(forgot), password: 'nueva-clave-3' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/expiró/);
  });

  test('email no registrado: misma respuesta genérica, sin token', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'no-existe@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.resetUrl).toBeUndefined();
  });
});
