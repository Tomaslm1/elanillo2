// Tests unitarios: vistas derivadas que hacen legible la especificación
// (leyenda, índice, trazabilidad, permisos por rol, resumen del modelo) y la
// arquitectura (decisiones en secciones, alternativas evaluadas). No usan BD ni IA.
const { getStage } = require('../ideator/stages');
const documents = require('../ideator/documents');
const F = require('./helpers/fixtures');

const approvedFrom = (overrides = {}) => {
  const out = {};
  ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE'].forEach((k) => {
    out[k] = { number: 1, data: getStage(k).normalize({ ...F[k], ...(overrides[k] || {}) }) };
  });
  return out;
};

describe('Especificación: vistas derivadas', () => {
  const featureId = F.MVP.features[0].id;
  const approved = approvedFrom({
    MVP: {
      requirements: { ...F.MVP.requirements, businessRules: [{ id: 'RN01', description: 'Un bloque se reserva una vez' }] },
      edgeCases: [{ id: 'CB01', category: 'INSUFFICIENT_PERMISSIONS', scenario: 'Otro estudiante cancela', expectedBehavior: 'Se rechaza según RN01' }],
    },
    API: { endpoints: F.API.endpoints.map((e, i) => ({ ...e, id: `API0${i + 1}`, authorization: i === 0 ? 'Aplica RN01' : e.authorization })) },
    FRONTEND: { screens: F.FRONTEND.screens.map((s, i) => ({ ...s, id: `UI0${i + 1}`, features: [featureId] })) },
  });
  const spec = documents.assemble('SPECIFICATION', '# P\n\n## 1. Resumen\nTexto', approved);

  test('leyenda de códigos con dónde se define cada familia', () => {
    expect(spec).toMatch(/\*\*Leyenda de códigos\*\*[\s\S]*\| RN01… \| Regla de negocio[^|]*\| Anexo A\.3 \|/);
    expect(spec).toMatch(/\| API01… \| Endpoint de la API \| Anexo G \|/);
  });

  test('índice con anclas que coinciden con los títulos', () => {
    expect(documents.anchor('Anexo G — API')).toBe('anexo-g--api');
    expect(documents.anchor('1. Resumen')).toBe('1-resumen');
    expect(spec).toMatch(/- \[Anexo E — Matriz de trazabilidad\]\(#anexo-e--matriz-de-trazabilidad\)/);
  });

  test('trazabilidad: funcionalidad → requisitos, casos, pantallas, endpoints y tablas; y regla → dónde se aplica', () => {
    const e = spec.slice(spec.indexOf('## Anexo E'), spec.indexOf('## Anexo F'));
    expect(e).toMatch(/\| Funcionalidad \| Requisitos \| Casos de uso \| Criterios \| Pantallas \| Endpoints \| Tablas \|/);
    expect(e).toMatch(new RegExp(`\\| ${featureId} [^|]+\\|[^\\n]*UI01, UI02`));
    expect(e).toMatch(/\| RN01 \| API01 \| — \| — \| CB01 \|/);
  });

  test('matriz de permisos por rol y acceso explícito en cada endpoint', () => {
    expect(spec).toMatch(/### G\.3 Matriz de permisos por rol/);
    expect(spec).toMatch(/#### API01 · [\s\S]*?\*\*Acceso:\*\* requiere sesión/);
  });

  test('resumen del modelo antes del SQL', () => {
    const f = spec.slice(spec.indexOf('## Anexo F'), spec.indexOf('## Anexo G'));
    expect(f.indexOf('### F.1 Resumen de tablas')).toBeLessThan(f.indexOf('CREATE TABLE'));
    expect(f).toMatch(/\| Código \| Tabla \| Columnas \| Depende de \(FK\) \| La referencian \| Únicos \|/);
  });

  test('casos borde en su propio anexo, con tipo; el plan de pruebas no los repite', () => {
    expect(spec).toMatch(/## Anexo C — Casos borde[\s\S]*\| CB01 \| Permisos \| Otro estudiante cancela \|/);
    const i = spec.slice(spec.indexOf('## Anexo I'), spec.indexOf('## Anexo J'));
    expect(i).toMatch(/Una prueba funcional por cada caso borde del Anexo C \(1\)/);
    expect(i).not.toMatch(/\| CB01 \|/);
  });
});

describe('Referencias a anexos y diagramas', () => {
  test('las letras de versiones anteriores citadas en el texto aprobado se traducen a las actuales', () => {
    expect(documents.remapLegacyText('El Anexo A aprobado incorpora BD37')).toBe('El Anexo F aprobado incorpora BD37');
    expect(documents.remapLegacyText('ver Anexos J.2 y J.3, y el Anexo F.2')).toBe('ver Anexos A.2 y A.3, y el Anexo C');
    expect(documents.remapLegacyText('Anexo M y Anexo N')).toBe('Anexo M y Anexo N');
    const approved = approvedFrom({ ARCHITECTURE: { ...F.ARCHITECTURE_AI, operations: { ...F.ARCHITECTURE_AI.operations, docker: 'Migraciones según el Anexo A.' } } });
    const arch = documents.assemble('ARCHITECTURE', '# X', approved);
    expect(arch).toContain('Migraciones según el Anexo F (Especificación).');
  });

  test('Mermaid: estados con espacios o tildes y etiquetas con caracteres reservados se corrigen', () => {
    const md = '```mermaid\nstateDiagram\n  [*] --> Sin confirmar : llega la hora; RN15\n  Sin confirmar --> Tomada : declara "Tomado"\n```';
    const out = documents.sanitizeMermaid(md);
    expect(out).toContain('stateDiagram-v2');
    expect(out).toContain('[*] --> Sinconfirmar : llega la hora RN15');
    expect(out).toContain('Sinconfirmar --> Tomada : declara Tomado');
    expect(documents.sanitizeMermaid('```mermaid\nflowchart LR\n  A --> B\n```')).toBe('```mermaid\nflowchart LR\n  A --> B\n```');
  });

  test('la guía de funcionamiento se agrega después del panorama, sin título duplicado', () => {
    const doc = documents.assemble('SPECIFICATION', '# P\n\n## 1. Resumen\nA', approvedFrom(), [], '# P\n\n## 9. Cómo funciona el producto\nB');
    expect(doc.match(/^# P$/gm)).toHaveLength(1);
    expect(doc.indexOf('## 1. Resumen')).toBeLessThan(doc.indexOf('## 9. Cómo funciona el producto'));
    expect(doc.indexOf('## 9. Cómo funciona el producto')).toBeLessThan(doc.indexOf('## Dónde está cada cosa'));
  });
});

describe('Arquitectura: decisiones legibles', () => {
  test('cada decisión en su sección, las largas en viñetas, y alternativas evaluadas con su puntaje', () => {
    const arch = {
      ...F.ARCHITECTURE_AI,
      selectedId: 'SPA_REST',
      evaluations: [
        { scenarioId: 'SPA_REST', justification: 'Encaja con una SPA y API REST para este producto', pros: ['simple'], cons: ['solo web'], fitScore: 5 },
        { scenarioId: 'MICROSERVICES', justification: 'Demasiados despliegues para un equipo chico', pros: ['escala'], cons: ['complejo'], fitScore: 2 },
      ],
      capabilities: { ...F.ARCHITECTURE_AI.capabilities, backgroundJobs: `${'Una cola persistente en PostgreSQL ejecuta las tareas. '.repeat(10)}Fin.` },
    };
    const doc = documents.assemble('ARCHITECTURE', '# X', approvedFrom({ ARCHITECTURE: arch }));
    expect(doc).toMatch(/## Anexo L — Alternativas evaluadas[\s\S]*\| \*\*SPA \+ API REST \+ base relacional \(elegida\)\*\* \| 5\/5 \|[\s\S]*\| 2\/5 \|/);
    expect(doc).toMatch(/### N\.2 Tareas de fondo\n\n\*Resuelve:[^\n]*\n\n- Una cola persistente/);
    expect(doc).toMatch(/## Anexo O — Operación[\s\S]*### O\.3 Ambientes/);
  });
});

describe('Ejemplos de solicitud y secciones pedidas por el caso', () => {
  test('cada endpoint con entrada trae un ejemplo mínimo con sus campos obligatorios', () => {
    const api = {
      ...F.API,
      endpoints: [
        {
          id: 'API31', method: 'POST', path: '/tomas/:t/acciones', summary: 'Declara una toma', requiresAuth: true, roles: ['titular'],
          params: {
            path: [{ name: 't', type: 'uuid', required: true }],
            headers: [{ name: 'Idempotency-Key', type: 'uuid', required: true }],
            body: [
              { name: 'accion', type: 'string', required: true, validation: 'Admite tomar, posponer u omitir.' },
              { name: 'version', type: 'integer', required: true },
              { name: 'motivo', type: 'string', required: false },
            ],
          },
          responses: [{ status: 201, description: 'Creada' }, { status: 401, description: 'Sin sesión' }, { status: 403, description: 'Sin permiso' }, { status: 422, description: 'Inválida' }],
        },
      ],
    };
    const spec = documents.assemble('SPECIFICATION', '# X', approvedFrom({ API: api }));
    const ex = spec.slice(spec.indexOf('**Ejemplo mínimo de solicitud**'));
    expect(ex).toMatch(/```http\nPOST \/api\/tomas\/[0-9a-f-]{36}\/acciones\nIdempotency-Key: [0-9a-f-]{36}\nContent-Type: application\/json/);
    expect(ex).toMatch(/"accion": "tomar",\n {2}"version": 3/);
    expect(ex.slice(0, ex.indexOf('**Respuestas'))).not.toContain('motivo');
    const [path, key] = [ex.match(/acciones/) && ex.match(/tomas\/([0-9a-f-]{36})/)[1], ex.match(/Idempotency-Key: (\S+)/)[1]];
    expect(path).not.toBe(key);
  });

  test('la especificación pide privacidad y contexto normativo; la arquitectura, pasos completos y plataformas', () => {
    const approved = approvedFrom();
    const [spec] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved);
    const [arch] = documents.buildDocumentMessages('ARCHITECTURE', { name: 'P' }, approved);
    expect(spec.content).toMatch(/## \d+\. Privacidad, consentimiento y contexto normativo/);
    expect(arch.content).toMatch(/clientes móviles iOS y Android[\s\S]*restaurar las semillas/);
    expect(arch.content).toMatch(/navegadores móviles/);
  });
});
