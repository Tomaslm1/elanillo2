// Tests unitarios: registro de supuestos (transversal a las 6 etapas) y
// partes determinísticas de los documentos finales (instrucciones para la
// IA implementadora, tabla de supuestos y anexo de pruebas).
// No usan BD ni IA.
const { STAGES, getStage } = require('../ideator/stages');
const { normalizeAssumptions, assumptionsMarkdown } = require('../ideator/assumptions');
const documents = require('../ideator/documents');
const F = require('./helpers/fixtures');

const blocking = (items) => items.filter((i) => i.type === 'blocking');

const approvedFrom = (overrides = {}) => {
  const out = {};
  ['PROBLEM', 'MVP', 'DATABASE', 'API', 'FRONTEND', 'ARCHITECTURE'].forEach((k) => {
    out[k] = { number: 1, data: getStage(k).normalize({ ...F[k], ...(overrides[k] || {}) }) };
  });
  return out;
};

describe('Supuestos', () => {
  test('todas las etapas tienen la lista de supuestos (vacía al empezar)', () => {
    STAGES.forEach((s) => {
      expect(s.empty().assumptions).toEqual([]);
      expect(s.normalize({}).assumptions).toEqual([]);
      expect(s.schema).toMatch(/assumptions/);
    });
  });

  test('normaliza: impacto válido (medio por defecto), sin confirmar por defecto, con id y descarta vacíos', () => {
    const list = normalizeAssumptions([
      { text: 'Se paga en CLP', impact: 'HIGH' },
      { text: 'Solo web', impact: 'rarísimo', confirmed: 'true', source: 'user' },
      { text: '   ' },
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ text: 'Se paga en CLP', impact: 'high', confirmed: false, source: 'ai' });
    expect(list[0].id).toMatch(/^sup_/);
    expect(list[1]).toMatchObject({ impact: 'medium', confirmed: true, source: 'user' });
  });

  test('un supuesto de impacto ALTO sin confirmar bloquea la etapa (no se asume en silencio)', () => {
    const problem = getStage('PROBLEM');
    const d = problem.normalize({ ...F.PROBLEM, assumptions: [{ id: 'sup_1', text: 'Solo estudiantes de la UAI', impact: 'high' }] });
    const items = blocking(problem.rules(d));
    expect(items.map((i) => i.id)).toContain('rule:problem.assumption.sup_1');
    expect(items[0].label).toMatch(/Confirmar o corregir el supuesto/);
  });

  test('al confirmarlo, o si su impacto es bajo/medio, deja de bloquear', () => {
    const mvp = getStage('MVP');
    const confirmed = mvp.normalize({ ...F.MVP, assumptions: [{ text: 'Pagos fuera del MVP', impact: 'high', confirmed: true }] });
    const medium = mvp.normalize({ ...F.MVP, assumptions: [{ text: 'Notificaciones solo por correo', impact: 'medium' }] });
    expect(blocking(mvp.rules(confirmed))).toEqual([]);
    expect(blocking(mvp.rules(medium))).toEqual([]);
  });

  test('la validación propia de cada etapa sigue funcionando (el envoltorio no la rompe)', () => {
    const db = getStage('DATABASE');
    const d = db.normalize({ entities: [{ name: 'x', attributes: [{ name: 'nombre', type: 'TEXT' }] }], assumptions: [] });
    expect(blocking(db.rules(d)).map((i) => i.label).join(' ')).toMatch(/clave primaria/);
  });

  test('la tabla de supuestos indica etapa, impacto, si está confirmado y quién lo propuso', () => {
    const approved = approvedFrom({ MVP: { assumptions: [{ text: 'Pagos | fuera', reason: 'Acota el MVP', impact: 'high', confirmed: true, source: 'user' }] } });
    const md = assumptionsMarkdown(approved, STAGES);
    expect(md).toMatch(/\| MVP y requisitos \| Pagos \/ fuera \| Acota el MVP \| alto \| Sí \| Equipo \|/);
  });

  test('sin supuestos, la tabla lo dice explícitamente', () => {
    expect(assumptionsMarkdown(approvedFrom(), STAGES)).toMatch(/No se registraron supuestos/);
  });
});

describe('Documentos finales: partes determinísticas', () => {
  const approved = approvedFrom();

  test('la especificación incluye instrucciones para la IA, supuestos y pruebas unitarias/funcionales', () => {
    const doc = documents.assemble('SPECIFICATION', '# TutorMatch — Especificación\n\n## 1. Resumen\nTexto', approved);
    const lines = doc.split('\n');
    expect(lines[0]).toBe('# TutorMatch — Especificación');
    expect(doc).toMatch(/Instrucciones para quien implemente/);
    expect(doc).toMatch(/## Anexo E — Supuestos/);
    expect(doc).toMatch(/## Anexo F — Pruebas unitarias y funcionales/);
    expect(doc).toMatch(/### F.1 Pruebas unitarias/);
    expect(doc).toMatch(/### F.2 Pruebas funcionales/);
    expect(doc.indexOf('Instrucciones')).toBeLessThan(doc.indexOf('## 1. Resumen'));
  });

  test('la arquitectura incluye instrucciones y supuestos, pero no repite el plan de pruebas', () => {
    const doc = documents.assemble('ARCHITECTURE', 'Sin título', approved);
    expect(doc.startsWith('> **Instrucciones')).toBe(true);
    expect(doc).toMatch(/## Anexo E — Supuestos/);
    expect(doc).not.toMatch(/Pruebas unitarias y funcionales/);
    expect(doc).toMatch(/## Anexo F — Capacidades del sistema/);
  });

  test('la especificación incluye casos de uso y criterios de aceptación; la arquitectura, sus capacidades', () => {
    const spec = documents.assemble('SPECIFICATION', '# X', approved);
    expect(spec).toMatch(/## Anexo G — Casos de uso/);
    expect(spec).toMatch(/## Anexo H — Criterios de aceptación/);
    const arch = documents.assemble('ARCHITECTURE', '# X', approved);
    expect(arch).toMatch(/\| Tareas de fondo \|/);
    const open = [{ severity: 'warning', message: 'Agregar el id del tratamiento a las alertas', fixes: [{ stage: 'API', change: 'Incluir tratamiento_id' }] }];
    const withOpen = documents.assemble('SPECIFICATION', '# X', approved, open);
    expect(withOpen).toMatch(/## Anexo I — Observaciones abiertas[\s\S]*1\. Agregar el id del tratamiento[\s\S]*\*\*API:\*\* Incluir tratamiento_id/);
    expect(spec).toMatch(/no dejó observaciones abiertas/);
    const messages = documents.buildDocumentMessages('ARCHITECTURE', { name: 'P' }, approved);
    expect(messages[0].content).toMatch(/Tareas de fondo y notificaciones/);
    expect(documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved)[0].content).toMatch(/Datos de prueba/);
  });

  test('el prompt de los documentos pide la sección de estrategia de pruebas', () => {
    const [sys] = documents.buildDocumentMessages('SPECIFICATION', { name: 'X' }, approved);
    expect(sys.content).toMatch(/Estrategia de pruebas/);
    const [sysArch] = documents.buildDocumentMessages('ARCHITECTURE', { name: 'X' }, approved);
    expect(sysArch.content).toMatch(/Pruebas automatizadas y CI/);
  });
});
