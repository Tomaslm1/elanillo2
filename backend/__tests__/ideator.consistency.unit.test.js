// Revisión final: cada observación de la IA trae cómo corregirla, etapa por etapa.
const consistency = require('../ideator/consistency');

describe('Correcciones recomendadas en la revisión de consistencia', () => {
  test('el prompt pide "fixes" por etapa y un máximo de observaciones', () => {
    const [system] = consistency.buildConsistencyMessages({ name: 'P' }, {});
    expect(system.content).toMatch(/"fixes"/);
    expect(system.content).toMatch(/Máximo 6 observaciones/);
  });

  test('normaliza: etapas válidas, correcciones ordenadas, errores primero y textos recortados', () => {
    const issues = consistency.normalizeIssues({
      issues: [
        { severity: 'warning', stages: ['frontend'], message: 'Sugerencia menor', fixes: [] },
        {
          severity: 'error',
          stages: ['API', 'NO_EXISTE'],
          message: 'Contradicción',
          fixes: [
            { stage: 'FRONTEND', change: 'Agregar la pantalla de cargas pendientes' },
            { stage: 'inventada', change: 'se descarta' },
            { stage: 'DATABASE', change: '' },
            { stage: 'database', change: 'Quitar la restricción única por instante' },
          ],
        },
        { severity: 'error', message: '' },
      ],
    });
    expect(issues).toHaveLength(2);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].fixes).toEqual([
      { stage: 'DATABASE', change: 'Quitar la restricción única por instante' },
      { stage: 'FRONTEND', change: 'Agregar la pantalla de cargas pendientes' },
    ]);
    expect(issues[0].stages).toEqual(['DATABASE', 'API', 'FRONTEND']);
    expect(issues[1]).toMatchObject({ severity: 'warning', stages: ['FRONTEND'], fixes: [] });
  });

  test('el revisor recibe la revisión anterior y solo bloquea contradicciones reales', () => {
    const prev = [{ severity: 'error', message: 'E04: no hay lista de cargas pendientes' }];
    const msgs = consistency.buildConsistencyMessages({ name: 'P', brief: 'Caso' }, {}, prev);
    expect(msgs[0].content).toMatch(/SOLO si hay una CONTRADICCIÓN REAL/);
    expect(msgs[1].content).toMatch(/REVISIÓN ANTERIOR[\s\S]*1\. \[error\] E04: no hay lista de cargas pendientes/);
    expect(consistency.buildConsistencyMessages({ name: 'P' }, {})[1].content).not.toMatch(/REVISIÓN ANTERIOR/);
  });

  test('cada observación corrige en máximo 2 etapas, empezando por donde nace el problema', () => {
    const [issue] = consistency.normalizeIssues({
      issues: [{ severity: 'error', message: 'X', fixes: ['FRONTEND', 'API', 'DATABASE', 'ARCHITECTURE'].map((stage) => ({ stage, change: 'cambio' })) }],
    });
    expect(issue.fixes.map((f) => f.stage)).toEqual(['DATABASE', 'API']);
  });

  test('el prompt pide mensajes cortos, sin códigos internos', () => {
    const [system] = consistency.buildConsistencyMessages({ name: 'P' }, {});
    expect(system.content).toMatch(/ESCRIBE CORTO Y SIMPLE/);
    expect(system.content).toMatch(/máximo 2\)|máximo 2/);
  });

  test('error solo para contradicciones reales: lo que falta es sugerencia; corrige servicio y pantalla juntos', () => {
    const [system] = consistency.buildConsistencyMessages({ name: 'P', brief: 'Documento base' }, {});
    expect(system.content).toMatch(/CONTRADICCIÓN REAL/);
    expect(system.content).toMatch(/Lo que FALTA no es error/);
    expect(system.content).toMatch(/incluye API y FRONTEND en la misma observación/);
  });

  test('roles: coincidencia flexible y avisos agrupados por rol (sin ruido)', () => {
    const ctx = {
      PROBLEM: { targetUsers: [{ name: 'Titular del perfil' }, { name: 'Cuidador colaborador' }, { name: 'Médico receptor' }, { name: 'Comercio de salud' }] },
      FRONTEND: { screens: [{ roles: ['Titular', 'Cuidador colaborador', 'Médico receptor o visitante con enlace', 'Usuario autenticado'], roleVariants: [] }] },
      API: { endpoints: [
        { method: 'GET', path: '/a', roles: ['titular', 'colaborador'] },
        { method: 'GET', path: '/b', roles: ['farmaceutico'] },
        { method: 'POST', path: '/c', roles: ['farmaceutico'] },
      ] },
    };
    expect(consistency.roleIssues(ctx).map((i) => i.message)).toEqual([
      'El usuario "Comercio de salud" no aparece en ninguna pantalla',
      '2 endpoints (por ejemplo "GET /b") exigen el rol "farmaceutico", que no es un usuario objetivo definido',
    ]);
  });

  test('limita a 6 observaciones y tolera respuestas vacías', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ severity: 'warning', message: `obs ${i}` }));
    expect(consistency.normalizeIssues({ issues: many })).toHaveLength(6);
    expect(consistency.normalizeIssues(null)).toEqual([]);
    expect(consistency.normalizeIssues({ issues: 'x' })).toEqual([]);
  });
});

describe('instrucciones a la IA', () => {
  const api = require('../ideator/stages/api');
  const engine = require('../ideator/engine');

  test('la etapa API le explica a la IA las reglas que revisa el sistema', () => {
    expect(api.schema).toMatch(/POST, PUT y PATCH SIEMPRE documentan params\.body/);
    expect(api.schema).toMatch(/413/);
    expect(api.STATUS_CODES).toEqual(expect.arrayContaining([410, 413, 415]));
  });

  test('las preguntas se piden en lenguaje simple y con recomendación', () => {
    const msgs = engine.buildChatMessages({ project: { name: 'P' }, stage: api, data: {}, checklist: [], ctx: {}, history: [] });
    expect(msgs[0].content).toMatch(/LENGUAJE SIMPLE/);
    expect(msgs[0].content).toMatch(/RECOMENDACIÓN/);
  });
});
