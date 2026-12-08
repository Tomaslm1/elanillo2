// Tests unitarios del plan de pruebas que Ideator genera para CADA PROYECTO
// (las pruebas unitarias y funcionales del producto que se está definiendo).
// Se derivan de las etapas aprobadas. No usan BD ni IA.
const { getStage } = require('../ideator/stages');
const { buildTestPlan, testPlanMarkdown } = require('../ideator/testPlan');
const F = require('./helpers/fixtures');

const approve = (keys, overrides = {}) =>
  Object.fromEntries(keys.map((k) => [k, { number: 1, data: getStage(k).normalize({ ...F[k], ...(overrides[k] || {}) }) }]));
const ALL = ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND'];
const scenarios = (list) => list.map((t) => t.scenario).join(' | ');

describe('Plan de pruebas por proyecto', () => {
  test('sin etapas aprobadas no hay pruebas, y crece a medida que se aprueban etapas', () => {
    expect(buildTestPlan({})).toEqual({ unit: [], functional: [], basedOn: [] });
    const soloMvp = buildTestPlan(approve(['PROBLEM', 'MVP']));
    const completo = buildTestPlan(approve(ALL));
    expect(soloMvp.basedOn).toEqual(['MVP']);
    expect(completo.basedOn).toEqual(['MVP', 'DATABASE', 'API', 'FRONTEND']);
    expect(completo.unit.length).toBeGreaterThan(soloMvp.unit.length);
    expect(completo.functional.length).toBeGreaterThan(soloMvp.functional.length);
  });

  test('UNITARIAS: cada regla de negocio del MVP', () => {
    const { unit } = buildTestPlan(approve(['MVP']));
    expect(unit).toEqual([expect.objectContaining({ id: 'TU-01', area: 'Reglas de negocio', stage: 'MVP', scenario: 'Un bloque solo puede reservarse una vez' })]);
  });

  test('UNITARIAS: restricciones del modelo de datos (obligatorios, únicos, FK y ON DELETE)', () => {
    const text = scenarios(buildTestPlan(approve(['DATABASE'])).unit);
    expect(text).toMatch(/"users" sin los campos obligatorios \(email, role\)/);
    expect(text).toMatch(/dos registros de "users" con el mismo "email"/);
    expect(text).toMatch(/"sessions" con "student_id" que no existe en "users"/);
    const cascade = buildTestPlan(approve(['DATABASE'])).unit.find((t) => /Eliminar un registro de "users"/.test(t.scenario));
    expect(cascade.expected).toMatch(/CASCADE/);
  });

  test('UNITARIAS: validaciones de parámetros y políticas de acceso de la API', () => {
    const api = {
      ...F.API,
      endpoints: [
        {
          id: 'ep_x', method: 'POST', path: '/sessions', summary: 'Agendar', entity: 'sessions', requiresAuth: true, roles: ['Estudiante'],
          requiresMembership: false, authorization: 'solo el propio estudiante',
          params: { path: [], query: [], headers: [], body: [{ name: 'starts_at', type: 'datetime', required: true, validation: 'debe ser una fecha futura' }] },
          responses: [{ status: 201, description: 'creada' }],
        },
      ],
    };
    const { unit } = buildTestPlan(approve(['API'], { API: api }));
    expect(unit.map((t) => t.area)).toEqual(['Validaciones · POST /api/sessions', 'Autorización']);
    expect(unit[0].scenario).toMatch(/"starts_at" \(datetime, obligatorio\): debe ser una fecha futura/);
    expect(unit[1].scenario).toMatch(/roles Estudiante; solo el propio estudiante/);
  });

  test('FUNCIONALES: recorrido principal de punta a punta y cada caso borde', () => {
    const { functional } = buildTestPlan(approve(['MVP']));
    expect(functional[0]).toMatchObject({ id: 'TF-01', area: 'Recorrido principal' });
    expect(functional[0].scenario).toMatch(/1\) Estudiante: Busca un ramo 2\) Estudiante: Agenda con un tutor/);
    expect(functional.filter((t) => t.area === 'Casos borde')).toHaveLength(F.MVP.edgeCases.length);
  });

  test('FUNCIONALES: una prueba por cada respuesta documentada de cada endpoint (éxito y errores)', () => {
    const { functional } = buildTestPlan(approve(['API']));
    const expected = F.API.endpoints.reduce((n, e) => n + e.responses.length, 0);
    expect(functional.filter((t) => t.area.startsWith('API · '))).toHaveLength(expected);
    expect(functional.find((t) => t.expected.startsWith('Responde 401')).scenario).toMatch(/Sin sesión/);
  });

  test('FUNCIONALES: lo que cambia en cada pantalla según el rol', () => {
    const fe = { ...F.FRONTEND, screens: F.FRONTEND.screens.map((s, i) => (i === 0 ? { ...s, roleVariants: [{ role: 'Tutor', differences: 'Ve su agenda en vez del buscador' }] } : s)) };
    const { functional } = buildTestPlan(approve(['FRONTEND'], { FRONTEND: fe }));
    const variants = fe.screens.reduce((n, sc) => n + (sc.roleVariants || []).length, 0);
    expect(functional).toHaveLength(variants);
    expect(functional).toContainEqual(expect.objectContaining({ stage: 'FRONTEND', area: `Interfaz · ${fe.screens[0].name}`, expected: 'Ve su agenda en vez del buscador' }));
  });

  test('Markdown: secciones de unitarias y funcionales con su cantidad, y celdas sin romper la tabla', () => {
    const plan = buildTestPlan(approve(ALL, { MVP: { requirements: { ...F.MVP.requirements, businessRules: [{ description: 'A | B\nC' }] } } }));
    const md = testPlanMarkdown(plan);
    expect(md).toMatch(new RegExp(`### F.1 Pruebas unitarias \\(${plan.unit.length}\\)`));
    expect(md).toMatch(new RegExp(`### F.2 Pruebas funcionales \\(${plan.functional.length}\\)`));
    expect(md).toMatch(/\| TU-01 \| Reglas de negocio \| A \/ B C \|/);
    expect(testPlanMarkdown(buildTestPlan({}))).toMatch(/Sin decisiones aprobadas/);
  });

  test('en el documento final, lo derivado de otros anexos se resume en reglas de cobertura sin cantidades', () => {
    const plan = buildTestPlan(approve(ALL));
    const md = testPlanMarkdown(plan, { compact: true });
    const all = [...plan.unit, ...plan.functional];
    const edge = all.filter((t) => t.area === 'Casos borde');
    const derived = all.filter((t) => t.area !== 'Casos borde');
    expect(derived.length).toBeGreaterThan(0);
    expect(md).toMatch(/### F.1 Reglas de cobertura\n/);
    // Sin totales fijos que queden desactualizados
    expect(md).not.toMatch(/\d+ pruebas\)/);
    expect(md).toContain('| Reglas de negocio | Unitaria | Por cada regla RN del Anexo J.3: un caso que la cumple y uno que intenta violarla; la violación se rechaza con un error claro y sin guardar cambios. |');
    // No promete "todo automatizado" sin decir qué pasa con lo que exige un dispositivo o proveedor real
    expect(md).toMatch(/evidencia manual registrada/);
    // Sin IDs internos que se salten ni referencias a la interfaz de Ideator
    expect(md).not.toMatch(/\| T[UF]-\d+ \|/);
    expect(md).not.toMatch(/pestaña/i);
    expect(md).toMatch(new RegExp(`### F.2 Casos borde \\(${edge.length}\\)`));
    edge.forEach((t) => expect(md).toContain(t.expected));
    expect(md.length).toBeLessThan(testPlanMarkdown(plan).length);
  });

  test('la regla del modelo de datos nombra solo los ON DELETE que usa el esquema', () => {
    const plan = buildTestPlan(approve(ALL));
    const md = testPlanMarkdown(plan, { compact: true, onDelete: ['RESTRICT', 'RESTRICT'] });
    expect(md).toMatch(/RESTRICT rechaza el borrado/);
    expect(md).not.toMatch(/CASCADE|SET NULL/);
    expect(testPlanMarkdown(plan, { compact: true, onDelete: [] })).not.toMatch(/ON DELETE/);
  });

  test('los casos borde fuera de esta entrega se nombran en una línea, sin detallarlos', () => {
    const plan = buildTestPlan(approve(ALL));
    plan.functional.push({ area: 'Casos borde', scenario: 'CB99 · Fuera del MVP: síntoma con IA caída', expected: 'No aplica' });
    const md = testPlanMarkdown(plan, { compact: true });
    expect(md).not.toContain('| CB99 |');
    expect(md).toMatch(/\*\*Fuera de esta entrega\*\* \(no se implementan ni se prueban\):\n- \*\*CB99\*\* síntoma con IA caída/);
  });
});
