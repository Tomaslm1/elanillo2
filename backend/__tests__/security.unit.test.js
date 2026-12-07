// Tests unitarios de los componentes críticos de seguridad: tokens JWT,
// autenticación (401) y autorización por rol y por proyecto (403/404).
// Se prueban aislados, con req/res falsos y Prisma simulado: no usan BD
// ni levantan el servidor.
jest.mock('../lib/prisma', () => ({ projectMember: { findUnique: jest.fn() }, $disconnect: jest.fn() }));

const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const tokens = require('../lib/tokens');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/authorize');
const { requireProjectRole } = require('../middleware/projectAuthorize');

const user = { id: 'u-1', email: 'ana@example.com', role: 'USER' };

function fakeRes() {
  const res = { statusCode: 200, body: null };
  res.status = jest.fn((c) => {
    res.statusCode = c;
    return res;
  });
  res.json = jest.fn((b) => {
    res.body = b;
    return res;
  });
  return res;
}

const run = async (mw, req) => {
  const res = fakeRes();
  const next = jest.fn();
  await mw(req, res, next);
  return { res, next };
};

afterEach(() => jest.clearAllMocks());

describe('Tokens JWT', () => {
  test('el access token lleva el id, el email y el rol', () => {
    const payload = tokens.verifyAccess(tokens.signAccess(user));
    expect(payload).toMatchObject({ sub: 'u-1', username: 'ana@example.com', role: 'USER' });
  });

  test('un refresh token no sirve como access token (y viceversa)', () => {
    expect(() => tokens.verifyAccess(tokens.signRefresh(user))).toThrow();
    expect(() => tokens.verifyRefresh(tokens.signAccess(user))).toThrow();
  });

  test('un token firmado con otro secreto se rechaza', () => {
    const forged = jwt.sign({ sub: 'u-1', role: 'ADMIN' }, 'secreto-falso');
    expect(() => tokens.verifyAccess(forged)).toThrow();
  });
});

describe('authenticate (401 = sin identidad válida)', () => {
  test('sin cookie → 401', async () => {
    const { res, next } = await run(authenticate, { cookies: {} });
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('token expirado → 401 con código TOKEN_EXPIRED (el frontend refresca la sesión)', async () => {
    const expired = jwt.sign({ sub: 'u-1', exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET || 'dev-secret');
    const { res } = await run(authenticate, { cookies: { token: expired } });
    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  test('token válido → deja pasar e inyecta el usuario en req.user', async () => {
    const req = { cookies: { token: tokens.signAccess(user) } };
    const { next } = await run(authenticate, req);
    expect(next).toHaveBeenCalled();
    expect(req.user.sub).toBe('u-1');
  });
});

describe('requireRole (403 = autenticado pero sin permiso)', () => {
  test('rol no permitido → 403, no 401', async () => {
    const { res } = await run(requireRole('ADMIN'), { user: { sub: 'u-1', role: 'USER' } });
    expect(res.statusCode).toBe(403);
  });

  test('rol permitido → pasa', async () => {
    const { next } = await run(requireRole('ADMIN', 'USER'), { user: { sub: 'u-1', role: 'USER' } });
    expect(next).toHaveBeenCalled();
  });
});

describe('requireProjectRole (privacidad de proyectos validada en el backend)', () => {
  const req = () => ({ user: { sub: 'u-1' }, params: { projectId: 'p-1' } });

  test('no es miembro → 404 (no revela que el proyecto existe)', async () => {
    prisma.projectMember.findUnique.mockResolvedValue(null);
    const { res, next } = await run(requireProjectRole('OWNER', 'EDITOR', 'VIEWER'), req());
    expect(res.statusCode).toBe(404);
    expect(next).not.toHaveBeenCalled();
  });

  test('invitación todavía pendiente → 404', async () => {
    prisma.projectMember.findUnique.mockResolvedValue({ role: 'EDITOR', status: 'PENDING' });
    const { res } = await run(requireProjectRole('EDITOR'), req());
    expect(res.statusCode).toBe(404);
  });

  test('miembro con rol insuficiente (VIEWER intentando editar) → 403', async () => {
    prisma.projectMember.findUnique.mockResolvedValue({ role: 'VIEWER', status: 'ACCEPTED' });
    const { res } = await run(requireProjectRole('OWNER', 'EDITOR'), req());
    expect(res.statusCode).toBe(403);
  });

  test('miembro con rol suficiente → pasa y deja la membresía en el request', async () => {
    const membership = { role: 'OWNER', status: 'ACCEPTED' };
    prisma.projectMember.findUnique.mockResolvedValue(membership);
    const r = req();
    const { next } = await run(requireProjectRole('OWNER'), r);
    expect(next).toHaveBeenCalled();
    expect(r.projectMembership).toBe(membership);
    // La consulta usa el usuario del TOKEN, no un dato que venga del cliente
    expect(prisma.projectMember.findUnique).toHaveBeenCalledWith({ where: { projectId_userId: { projectId: 'p-1', userId: 'u-1' } } });
  });

  test('sin usuario autenticado → 401; falla la BD → 500 sin dejar pasar', async () => {
    expect((await run(requireProjectRole('OWNER'), { params: { projectId: 'p-1' } })).res.statusCode).toBe(401);
    prisma.projectMember.findUnique.mockRejectedValue(new Error('BD caída'));
    const { res, next } = await run(requireProjectRole('OWNER'), req());
    expect(res.statusCode).toBe(500);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('Protección de la BD real', () => {
  const globalSetup = require('./helpers/globalSetup');
  const original = process.env.DATABASE_URL;
  afterEach(() => {
    process.env.DATABASE_URL = original;
    delete process.env.ALLOW_REMOTE_TEST_DB;
  });

  test('las pruebas se niegan a correr contra Supabase (crearían y borrarían datos reales)', async () => {
    process.env.DATABASE_URL = 'postgresql://postgres.x:y@aws-0-us-west-2.pooler.supabase.com:6543/postgres';
    await expect(globalSetup()).rejects.toThrow(/no se corren contra la BD real/);
  });
});
