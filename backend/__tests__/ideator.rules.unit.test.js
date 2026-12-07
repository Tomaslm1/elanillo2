// Tests unitarios de la lógica crítica del Ideator (Sprints 4-10): reglas
// bloqueantes vs abiertas, validaciones de cada etapa y coherencia entre
// etapas. No usan BD ni IA.
const { getStage } = require('../ideator/stages');
const engine = require('../ideator/engine');
const { deterministicIssues } = require('../ideator/consistency');
const { erDiagram, navigationMap, sqlSchema } = require('../ideator/diagrams');
const F = require('./helpers/fixtures');

const problem = getStage('PROBLEM');
const mvp = getStage('MVP');
const db = getStage('DATABASE');
const api = getStage('API');
const fe = getStage('FRONTEND');
const arch = getStage('ARCHITECTURE');

const blocking = (items) => items.filter((i) => i.type === 'blocking');
const labels = (items) => items.map((i) => i.label).join(' | ');

const ctxUpTo = (key) => {
  const order = ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND'];
  const ctx = {};
  for (const k of order) {
    if (k === key) break;
    ctx[k] = getStage(k).normalize(F[k]);
  }
  return ctx;
};

describe('Clasificación de información abierta vs bloqueante', () => {
  test('un ítem de la IA es bloqueante solo si lo declara explícitamente', () => {
    expect(engine.classifyAiItem({ type: 'blocking' })).toBe('blocking');
    expect(engine.classifyAiItem({ type: 'BLOCKING' })).toBe('blocking');
    expect(engine.classifyAiItem({ type: 'open' })).toBe('open');
    expect(engine.classifyAiItem({})).toBe('open');
    expect(engine.classifyAiItem({ type: 'critico' })).toBe('open');
  });

  test('los ítems de la IA marcados resueltos a mano se respetan aunque la IA los vuelva a mandar pendientes', () => {
    const prev = [{ id: 'ai:presupuesto', source: 'ai', label: 'Presupuesto', type: 'open', status: 'resolved', manuallyResolved: { by: 'u1' } }];
    const items = engine.normalizeAiItems([{ label: 'Presupuesto', type: 'open', status: 'pending' }], prev);
    expect(items[0].status).toBe('resolved');
  });

  test('pendingBlocking ignora los abiertos y los resueltos', () => {
    const list = [
      { type: 'blocking', status: 'pending' },
      { type: 'blocking', status: 'resolved' },
      { type: 'open', status: 'pending' },
    ];
    expect(engine.pendingBlocking(list)).toHaveLength(1);
    expect(engine.progress(list)).toEqual({ total: 3, resolved: 1, pending: 2, blocking: 1 });
  });

  test('parseJsonReply tolera bloques ```json y texto alrededor', () => {
    expect(engine.parseJsonReply('{"reply":"hola"}')).toEqual({ reply: 'hola' });
    expect(engine.parseJsonReply('```json\n{"reply":"x"}\n```')).toEqual({ reply: 'x' });
    expect(engine.parseJsonReply('Aquí va: {"reply":"y"} listo')).toEqual({ reply: 'y' });
    expect(engine.parseJsonReply('sin json')).toBeNull();
  });
});

describe('Etapa Problema (motor conversacional, usuarios objetivo, resultados)', () => {
  test('vacía: problema, necesidad, usuarios y resultados son bloqueantes; contexto es abierto', () => {
    const items = problem.rules(problem.empty());
    const ids = items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['rule:problem.problem', 'rule:problem.need', 'rule:problem.users', 'rule:problem.outcomes']));
    expect(items.find((i) => i.id === 'rule:problem.context').type).toBe('open');
  });

  test('cada tipo de usuario necesita características y expectativas', () => {
    const d = problem.normalize({ ...F.PROBLEM, targetUsers: [{ name: 'Tutor', characteristics: [], expectations: [] }] });
    expect(blocking(problem.rules(d)).length).toBe(2);
  });

  test('con datos completos no hay bloqueantes', () => {
    expect(blocking(problem.rules(problem.normalize(F.PROBLEM)))).toHaveLength(0);
  });
});

describe('Etapa MVP (alcance, recorrido, requisitos, casos borde)', () => {
  test('sin funcionalidades dentro del MVP no se puede avanzar', () => {
    const d = mvp.normalize({ ...F.MVP, features: F.MVP.features.map((f) => ({ ...f, inScope: false })) });
    expect(labels(blocking(mvp.rules(d)))).toMatch(/alcance del MVP/);
  });

  test('un paso del recorrido que usa una funcionalidad fuera del MVP es bloqueante', () => {
    const d = mvp.normalize({ ...F.MVP, mainFlow: [{ actor: 'Estudiante', action: 'Paga', featureId: 'feat_pagos' }] });
    expect(labels(blocking(mvp.rules(d)))).toMatch(/fuera del MVP/);
  });

  test('pregunta por las 6 categorías de casos borde del enunciado', () => {
    const d = mvp.normalize({ ...F.MVP, edgeCases: [] });
    const edge = blocking(mvp.rules(d)).filter((i) => i.id.startsWith('rule:mvp.edge.'));
    expect(edge.map((i) => i.id).sort()).toEqual(
      ['ACTION_NOT_POSSIBLE', 'DEPENDENCY_DOWN', 'INSUFFICIENT_PERMISSIONS', 'INVALID_DATA', 'MISSING_DATA', 'MISSING_RESOURCE'].map((c) => `rule:mvp.edge.${c}`).sort()
    );
  });

  test('prioridad WONT siempre queda fuera del MVP', () => {
    const d = mvp.normalize({ features: [{ name: 'X', priority: 'WONT', inScope: true }] });
    expect(d.features[0].inScope).toBe(false);
  });

  test('datos completos: sin bloqueantes', () => {
    expect(blocking(mvp.rules(mvp.normalize(F.MVP)))).toHaveLength(0);
  });
});

describe('Etapa Base de datos (restricciones)', () => {
  test('modelo válido no tiene errores', () => {
    expect(db.validate(db.normalize(F.DATABASE))).toEqual([]);
  });

  test('detecta tabla sin PK, FK a tabla inexistente, tipo inválido e índice con columna inexistente', () => {
    const d = db.normalize({
      entities: [
        {
          name: 'pedidos',
          attributes: [
            { name: 'cliente_id', type: 'UUID', references: { entity: 'clientes', attribute: 'id' } },
            { name: 'monto', type: 'DINERO' },
          ],
          indexes: [{ columns: ['fecha'] }],
        },
      ],
      relations: [],
    });
    const errors = db.validate(d).join(' | ');
    expect(errors).toMatch(/no tiene clave primaria/);
    expect(errors).toMatch(/"clientes", que no existe/);
    expect(errors).toMatch(/tipo inválido/);
    expect(errors).toMatch(/columna "fecha"/);
  });

  test('FK con tipo distinto al de la PK referenciada es error', () => {
    const d = db.normalize({
      entities: [
        { name: 'a', attributes: [{ name: 'id', type: 'UUID', primaryKey: true }] },
        { name: 'b', attributes: [{ name: 'id', type: 'UUID', primaryKey: true }, { name: 'a_id', type: 'INTEGER', references: { entity: 'a', attribute: 'id' } }] },
      ],
    });
    expect(db.validate(d).join()).toMatch(/no coincide en tipo/);
  });

  test('los errores de validación se convierten en pendientes bloqueantes', () => {
    const d = db.normalize({ entities: [{ name: 'x', attributes: [{ name: 'nombre', type: 'TEXT' }] }] });
    expect(blocking(db.rules(d)).length).toBeGreaterThan(0);
  });

  test('genera diagrama ER y SQL desde el modelo', () => {
    const d = db.normalize(F.DATABASE);
    const er = erDiagram(d);
    expect(er).toMatch(/^erDiagram/);
    expect(er).toMatch(/users \|\|--o\{ sessions/);
    const sql = sqlSchema(d);
    expect(sql).toMatch(/CREATE TABLE "users"/);
    expect(sql).toMatch(/FOREIGN KEY \("student_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
  });
});

describe('Etapa API (401 vs 403, membresía, coherencia con el modelo)', () => {
  const ctx = ctxUpTo('API');

  test('la API de ejemplo no tiene bloqueantes', () => {
    expect(blocking(api.rules(api.normalize(F.API), ctx))).toEqual([]);
  });

  test('endpoint autenticado sin 401 → bloqueante; con rol sin 403 → bloqueante', () => {
    const d = api.normalize({
      ...F.API,
      endpoints: [{ method: 'DELETE', path: '/sessions', entity: 'sessions', requiresAuth: true, roles: ['Tutor'], responses: [{ status: 204 }] }],
    });
    const text = labels(blocking(api.rules(d, ctx)));
    expect(text).toMatch(/no documenta 401/);
    expect(text).toMatch(/no documenta 403/);
  });

  test('recurso por :id sin validación de membresía/propiedad es bloqueante', () => {
    const d = api.normalize({
      ...F.API,
      endpoints: [{ method: 'GET', path: '/sessions/:id', entity: 'sessions', requiresAuth: true, params: { path: [{ name: 'id' }] }, responses: [{ status: 200 }, { status: 401 }, { status: 404 }] }],
    });
    expect(labels(blocking(api.rules(d, ctx)))).toMatch(/debe exigir membresía/);
  });

  test('endpoint sobre una entidad que no existe en el modelo aprobado es bloqueante', () => {
    const d = api.normalize({
      ...F.API,
      endpoints: [{ method: 'GET', path: '/pagos', entity: 'pagos', requiresAuth: false, responses: [{ status: 200 }] }],
    });
    expect(labels(blocking(api.rules(d, ctx)))).toMatch(/no existe en el modelo de datos aprobado/);
  });

  test('parámetro de ruta no documentado es bloqueante', () => {
    const d = api.normalize({
      ...F.API,
      endpoints: [{ method: 'GET', path: '/users/:userId', entity: 'users', requiresAuth: true, requiresMembership: true, responses: [{ status: 200 }, { status: 401 }, { status: 403 }, { status: 404 }] }],
    });
    expect(labels(blocking(api.rules(d, ctx)))).toMatch(/":userId"/);
  });
});

describe('Etapa Frontend (coherencia con alcance y endpoints, roles, navegación)', () => {
  const ctx = ctxUpTo('FRONTEND');

  test('el frontend de ejemplo no tiene bloqueantes', () => {
    expect(blocking(fe.rules(fe.normalize(F.FRONTEND), ctx))).toEqual([]);
  });

  test('pantalla con funcionalidad fuera del MVP o endpoint inexistente → bloqueante', () => {
    const d = fe.normalize({
      ...F.FRONTEND,
      screens: [...F.FRONTEND.screens, { id: 'scr_pay', name: 'Pagar', roles: ['Estudiante'], features: ['feat_pagos'], endpoints: ['POST /api/payments'], components: [{ type: 'form', label: 'Tarjeta' }] }],
    });
    const text = labels(blocking(fe.rules(d, ctx)));
    expect(text).toMatch(/FUERA del MVP/);
    expect(text).toMatch(/no existe en la API aprobada/);
  });

  test('funcionalidad del MVP sin pantalla → bloqueante', () => {
    const d = fe.normalize({ ...F.FRONTEND, screens: [F.FRONTEND.screens[0]], navigation: [] });
    expect(labels(blocking(fe.rules(d, ctx)))).toMatch(/"Agendar sesión" del MVP no tiene ninguna pantalla/);
  });

  test('con 2 tipos de usuario exige vistas diferenciadas por rol', () => {
    const d = fe.normalize({
      ...F.FRONTEND,
      screens: F.FRONTEND.screens.map((s) => ({ ...s, roles: ['Estudiante'], roleVariants: [] })),
    });
    expect(labels(blocking(fe.rules(d, ctx)))).toMatch(/qué pantallas\/acciones cambian según el rol/);
  });

  test('pantalla sin mockup → bloqueante; mapa de navegación en mermaid', () => {
    const d = fe.normalize({ ...F.FRONTEND, screens: F.FRONTEND.screens.map((s) => ({ ...s, components: [] })) });
    expect(labels(blocking(fe.rules(d, ctx)))).toMatch(/no tiene mockup/);
    expect(navigationMap(fe.normalize(F.FRONTEND))).toMatch(/scr_search -->\|Elegir tutor\| scr_book/);
  });
});

describe('Etapa Arquitectura (5 escenarios, selección, auth, operación, compatibilidad)', () => {
  const ctx = { ...ctxUpTo('FRONTEND'), FRONTEND: fe.normalize(F.FRONTEND) };

  test('la IA no puede seleccionar/confirmar por el usuario', () => {
    const d = arch.normalize(F.ARCHITECTURE_AI, arch.empty());
    expect(d.selectedId).toBeNull();
    expect(d.confirmed).toBe(false);
    expect(labels(blocking(arch.rules(d, ctx)))).toMatch(/Seleccionar y confirmar/);
  });

  test('con selección confirmada y todo documentado no hay bloqueantes', () => {
    const d = arch.normalize(F.ARCHITECTURE_AI, { selectedId: 'SPA_REST', confirmed: true });
    expect(blocking(arch.rules(d, ctx))).toEqual([]);
  });

  test('base documental con modelo relacional → incompatibilidad bloqueante', () => {
    const d = arch.normalize(F.ARCHITECTURE_AI, { selectedId: 'SERVERLESS_BAAS', confirmed: true });
    expect(labels(blocking(arch.rules(d, ctx)))).toMatch(/base documental/);
  });

  test('frontend móvil con escenario solo web → incompatibilidad', () => {
    const issues = arch.checkCompatibility('SPA_REST', { FRONTEND: { platform: 'mobile' } });
    expect(issues[0].level).toBe('error');
  });

  test('faltan aspectos operacionales y de autenticación → bloqueantes', () => {
    const d = arch.normalize({ ...F.ARCHITECTURE_AI, auth: {}, operations: {} }, { selectedId: 'SPA_REST', confirmed: true });
    const text = labels(blocking(arch.rules(d, ctx)));
    expect(text).toMatch(/identidad/);
    expect(text).toMatch(/Docker/);
    expect(text).toMatch(/variables de entorno/);
    expect(text).toMatch(/observabilidad/);
  });
});

describe('Consistencia entre etapas', () => {
  const approved = {};
  ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND'].forEach((k, i) => {
    approved[k] = { number: 1, data: getStage(k).normalize(F[k]) };
  });
  approved.ARCHITECTURE = { number: 1, data: arch.normalize(F.ARCHITECTURE_AI, { selectedId: 'SPA_REST', confirmed: true }) };
  const ov = Object.keys(approved).map((k) => ({ key: k, title: k, status: 'APPROVED', outdated: false }));

  test('proyecto coherente: sin errores', () => {
    expect(deterministicIssues(ov, approved, {}).filter((i) => i.severity === 'error')).toEqual([]);
  });

  test('si se cambia el MVP después de aprobar el frontend, se detecta la contradicción', () => {
    const changed = { ...approved, MVP: { number: 2, data: mvp.normalize({ ...F.MVP, features: F.MVP.features.filter((f) => f.id !== 'feat_agendar') }) } };
    const errors = deterministicIssues(ov, changed, {}).filter((i) => i.severity === 'error');
    const fe = errors.filter((e) => e.stages[0] === 'FRONTEND');
    expect(fe.map((e) => e.message).join(' | ')).toMatch(/"Agendar" cubre una funcionalidad que no está en el MVP/);
    expect(fe.every((e) => e.kind === 'needs_review')).toBe(true);
  });

  test('una etapa aprobada ANTES de un cambio de reglas queda "requiere revisión" (no como contradicción)', () => {
    // MVP aprobado sin los casos borde de datos inválidos ni de acción imposible
    const viejo = { ...approved, MVP: { number: 1, data: mvp.normalize({ ...F.MVP, edgeCases: F.MVP.edgeCases.slice(0, 4) }) } };
    const issues = deterministicIssues(ov, viejo, {});
    const review = issues.filter((i) => i.kind === 'needs_review');
    expect(review.map((i) => i.stages[0])).toEqual(['MVP', 'MVP']);
    expect(review.map((i) => i.message).join(' | ')).toMatch(/datos inválidos/);
    expect(issues.some((i) => /Contradicc/.test(i.kind))).toBe(false);
  });

  test('no repite el mismo problema dos veces', () => {
    const viejo = { ...approved, MVP: { number: 1, data: mvp.normalize({ ...F.MVP, edgeCases: [] }) } };
    const states = { MVP: { checklist: mvp.rules(viejo.MVP.data) } };
    const issues = deterministicIssues(ov, viejo, states);
    const keys = issues.map((i) => `${i.stages.join()}|${i.message}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test('etapas no aprobadas o desactualizadas bloquean el cierre', () => {
    const ov2 = ov.map((s) => (s.key === 'API' ? { ...s, status: 'DRAFT' } : s.key === 'FRONTEND' ? { ...s, outdated: true } : s));
    const msgs = deterministicIssues(ov2, approved, {}).map((i) => i.message).join(' | ');
    expect(msgs).toMatch(/"API" no está aprobada/);
    expect(msgs).toMatch(/desactualizada/);
    const kinds = deterministicIssues(ov2, approved, {}).map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(['not_approved', 'outdated']));
  });
});
