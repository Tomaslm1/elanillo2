// La revisión final converge: después de la primera revisión solo se buscan
// contradicciones, lo ya considerado no se vuelve a pedir, y una corrección
// solo cambia lo que nombra.
const consistency = require('../ideator/consistency');
const { keepUnmentioned, mentions } = require('../ideator/patch');

describe('Revisión de seguimiento', () => {
  const considered = [
    { severity: 'warning', message: 'Falta el estado del trámite pendiente', fixes: [{ stage: 'API', change: 'Agregar POST /identidad/estado' }] },
    { severity: 'warning', message: 'La conciliación no separa faltantes', fixes: [{ stage: 'FRONTEND', change: 'Separar cantidades' }] },
  ];

  test('el prompt de seguimiento verifica contradicciones, no repite lo considerado y no admite advertencias nuevas', () => {
    const prevErrors = [{ severity: 'error', message: 'El índice de alerta no calza' }];
    const [, user] = consistency.buildConsistencyMessages({ name: 'P', brief: 'Caso' }, {}, prevErrors, { considered });
    expect(user.content).toMatch(/REVISIÓN DE SEGUIMIENTO/);
    expect(user.content).toMatch(/CONTRADICCIONES ANTERIORES[\s\S]*1\. El índice de alerta no calza/);
    expect(user.content).toMatch(/DECISIONES YA CONSIDERADAS[\s\S]*NO las reportes de nuevo[\s\S]*1\. Falta el estado[\s\S]*2\. La conciliación/);
    expect(user.content).toMatch(/SOLO contradicciones reales/);
    const [system] = consistency.buildConsistencyMessages({ name: 'P' }, {}, [], { considered });
    expect(system.content).toMatch(/"resolved"/);
    // La primera revisión no cambia
    const [, first] = consistency.buildConsistencyMessages({ name: 'P' }, {}, []);
    expect(first.content).not.toMatch(/SEGUIMIENTO/);
  });

  test('el resultado de seguimiento descarta advertencias nuevas, conserva lo considerado y quita lo resuelto', () => {
    const issues = consistency.mergeFollowUp(
      {
        issues: [
          { severity: 'error', message: 'Contradicción nueva', fixes: [{ stage: 'API', change: 'x' }] },
          { severity: 'warning', message: 'Una idea más', fixes: [{ stage: 'API', change: 'y' }] },
        ],
        resolved: [2],
      },
      considered
    );
    expect(issues.map((i) => i.message)).toEqual(['Contradicción nueva', 'Falta el estado del trámite pendiente']);
  });
});

describe('Corrección como parche', () => {
  const prev = {
    baseUrl: '/api',
    endpoints: [
      { id: 'A01', method: 'GET', path: '/pacientes/:p', summary: 'Ver perfil' },
      { id: 'A02', method: 'GET', path: '/pacientes/:p/documentos', summary: 'Listar documentos' },
      { id: 'A03', method: 'POST', path: '/tomas', summary: 'Declarar toma' },
    ],
  };

  test('un endpoint que la corrección no nombra queda igual; el nombrado cambia y lo nuevo entra', () => {
    const next = {
      ...prev,
      endpoints: [
        { id: 'A01', method: 'GET', path: '/pacientes/:p', summary: 'Ver perfil REESCRITO' },
        { id: 'A02', method: 'GET', path: '/pacientes/:p/documentos', summary: 'Listar documentos con filtro' },
        { id: 'A03', method: 'POST', path: '/tomas', summary: 'Declarar toma' },
        { id: 'A04', method: 'GET', path: '/sesion/dispositivos/:i', summary: 'Nuevo' },
      ],
    };
    const { data, kept } = keepUnmentioned('API', prev, next, 'En GET /pacientes/:p/documentos agregar el filtro; agregar GET /sesion/dispositivos/:i');
    expect(data.endpoints.map((e) => e.summary)).toEqual(['Ver perfil', 'Listar documentos con filtro', 'Declarar toma', 'Nuevo']);
    expect(kept).toEqual(['A01']);
  });

  test('lo que la IA borra sin que la corrección lo nombre vuelve en su lugar; lo nombrado sí se puede quitar', () => {
    const next = { ...prev, endpoints: [prev.endpoints[1]] };
    const { data } = keepUnmentioned('API', prev, next, 'Quitar A03');
    expect(data.endpoints.map((e) => e.id)).toEqual(['A01', 'A02']);
  });

  test('en el MVP solo se impiden los borrados no pedidos (las reglas pueden ajustarse)', () => {
    const mvp = { requirements: { businessRules: [{ id: 'RN01', description: 'a' }, { id: 'RN02', description: 'b' }] } };
    const next = { requirements: { businessRules: [{ id: 'RN01', description: 'a cambiada' }] } };
    const { data } = keepUnmentioned('MVP', mvp, next, 'Ajustar quién recibe los avisos');
    expect(data.requirements.businessRules).toEqual([{ id: 'RN01', description: 'a cambiada' }, { id: 'RN02', description: 'b' }]);
  });

  test('las menciones son de palabra o ruta completa, sin tildes ni mayúsculas', () => {
    expect(mentions('En «Ficha, antecedentes y autorización», explicar', ['Ficha, antecedentes y autorizacion'])).toBe(true);
    expect(mentions('cambiar acceso_rol', ['acceso'])).toBe(false);
    expect(mentions('En GET /pacientes/:p/documentos', ['GET /pacientes/:p'])).toBe(false);
  });
});
