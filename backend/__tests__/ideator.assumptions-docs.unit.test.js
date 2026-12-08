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
    expect(md).toMatch(/^\| ID \| Área \| Supuesto/);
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
    expect(doc).toMatch(/### F.1 Cobertura derivada de los contratos/);
    expect(doc).toMatch(/## Anexo J — Funcionalidades, requisitos, reglas de negocio[\s\S]*### J.3 Reglas de negocio/);
    expect(doc).toMatch(/### F.3 Pruebas funcionales específicas/);
    expect(doc.indexOf('Instrucciones')).toBeLessThan(doc.indexOf('## 1. Resumen'));
  });

  test('la arquitectura no duplica los contratos de la especificación (una sola fuente de verdad)', () => {
    const doc = documents.assemble('ARCHITECTURE', 'Sin título', approved);
    expect(doc.startsWith('> **Instrucciones')).toBe(true);
    expect(doc).not.toMatch(/Pruebas unitarias y funcionales/);
    expect(doc).not.toMatch(/CREATE TABLE/);
    expect(doc).not.toMatch(/\| Supuesto \|/);
    expect(doc).toMatch(/## Anexo C — Capacidades del sistema/);
    expect(doc).toMatch(/## Anexo D — Contratos que viven en la Especificación[\s\S]*Anexo A[\s\S]*Anexo C[\s\S]*Anexo E/);
  });

  test('las instrucciones fijan la ruta base aprobada de la API en ambos documentos', () => {
    const base = approved.API.data.baseUrl;
    for (const kind of ['SPECIFICATION', 'ARCHITECTURE']) {
      expect(documents.assemble(kind, '# X', approved)).toContain(`cuelgan de \`${base}\``);
      expect(documents.buildDocumentMessages(kind, { name: 'P' }, approved)[0].content).toContain(`La API vive bajo \`${base}\``);
    }
  });

  test('el texto aprobado de requisitos, reglas y operación va literal en anexos (el cuerpo solo lo resume)', () => {
    const spec = documents.assemble('SPECIFICATION', '# X', approved);
    expect(spec).toMatch(/### J.3 Reglas de negocio\n\n- \*\*rn_1\*\* Un bloque solo puede reservarse una vez/);
    expect(spec).toMatch(/### F.1 Cobertura[\s\S]*\| Reglas de negocio \| Unitaria \| Por cada regla RN del Anexo J.3/);
    const arch = documents.assemble('ARCHITECTURE', '# X', { ...approved, ARCHITECTURE: { number: 1, data: getStage('ARCHITECTURE').normalize(F.ARCHITECTURE_AI) } });
    expect(arch).not.toMatch(/\| Ambientes \|  \|/);
    expect(arch).toMatch(/## Anexo B.1 — Autenticación y operación[\s\S]*\| Sesión \/ token \| JWT corto \+ refresh \|/);
    const [sys] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved);
    expect(sys.content).toMatch(/9\. Reglas de negocio .*Anexo J/);
  });

  test('el SQL lleva la descripción aprobada de cada tabla, los valores de cada ENUM y fechas con zona horaria', () => {
    const { sqlSchema } = require('../ideator/diagrams');
    const db = getStage('DATABASE').normalize({
      entities: [{ name: 'cita', description: 'Una cita por bloque. EXCLUDE USING gist para que no se solapen.', attributes: [
        { name: 'id', type: 'UUID', primaryKey: true },
        { name: 'estado', type: 'ENUM', values: ['pendiente', 'confirmada'] },
        { name: 'inicio', type: 'TIMESTAMP' },
      ] }],
    });
    const sql = sqlSchema(db);
    expect(sql).toMatch(/-- Una cita por bloque\. EXCLUDE USING gist[^\n]*\nCREATE TABLE "cita"/);
    expect(sql).toMatch(/"estado" TEXT NOT NULL CHECK \("estado" IN \('pendiente', 'confirmada'\)\)/);
    expect(sql).toMatch(/"inicio" TIMESTAMPTZ\(3\)/);
    const sinValores = getStage('DATABASE').normalize({ entities: [{ name: 'x', attributes: [{ name: 'id', type: 'UUID', primaryKey: true }, { name: 'tipo', type: 'ENUM' }] }] });
    const item = getStage('DATABASE').rules(sinValores).find((i) => i.id === 'rule:db.enumValues');
    expect(item).toMatchObject({ type: 'open' });
    expect(item.label).toMatch(/x\.tipo/);
  });

  test('requisitos no funcionales: se registran con métrica y salen en el Anexo J.5; los títulos no arrastran instrucciones', () => {
    const mvp = getStage('MVP').normalize({ ...F.MVP, requirements: { ...F.MVP.requirements, nonFunctional: [{ id: 'RNF01', category: 'rendimiento', description: 'Carga rápida', metric: 'p95 < 2 s' }] } });
    expect(mvp.requirements.nonFunctional).toEqual([expect.objectContaining({ id: 'RNF01', metric: 'p95 < 2 s' })]);
    const spec = documents.assemble('SPECIFICATION', '# X\n\n## 9. Reglas de negocio (agrúpalas; no copies)\nTexto', { ...approved, MVP: { number: 1, data: mvp } });
    expect(spec).toMatch(/### J.5 Requisitos no funcionales[\s\S]*\| RNF01 \| rendimiento \| Carga rápida \| p95 < 2 s \|/);
    expect(spec).toMatch(/\n## 9\. Reglas de negocio\n/);
    expect(documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved)[0].content).toMatch(/nunca dejes un código sin definir/);
  });

  test('cada código que el texto puede citar (API, UI, BD, CB, P, supuestos) aparece junto a su definición', () => {
    const { code } = require('../ideator/util');
    expect(code('API33')).toBe('API33');
    expect(code('BORDE-ANEXOS')).toBe('BORDE-ANEXOS');
    expect(code('rf_k3j2')).toBe('');
    expect(code('Carolina')).toBe('');
    const conCodigos = approvedFrom({
      MVP: { mainFlow: [{ id: 'P01', actor: 'Estudiante', action: 'Busca tutor', featureId: F.MVP.features[0].id }], edgeCases: [{ id: 'CB36', category: 'OTHER', scenario: 'Cambio de hora', expectedBehavior: 'Una sola toma' }], assumptions: [{ id: 'SUP01', text: 'Pagos fuera', reason: 'Acota', impact: 'low', confirmed: true }] },
      API: { endpoints: F.API.endpoints.map((e, i) => ({ ...e, id: `API${String(i + 1).padStart(2, '0')}` })) },
      FRONTEND: { screens: F.FRONTEND.screens.map((s) => ({ ...s, id: 'UI01' })).slice(0, 1) },
      DATABASE: { entities: F.DATABASE.entities.map((e, i) => ({ ...e, id: `BD${String(i + 1).padStart(2, '0')}` })) },
    });
    const spec = documents.assemble('SPECIFICATION', '# X', conCodigos);
    expect(spec).toMatch(/\| ID \| Método \| Ruta/);
    expect(spec).toMatch(/\| API01 \| /);
    expect(spec).toMatch(/#### API01 · /);
    expect(spec).toMatch(/#### UI01 · /);
    expect(spec).toMatch(/-- BD01\b[^\n]*\nCREATE TABLE/);
    expect(spec).toMatch(/CB36 · Cambio de hora/);
    expect(spec).toMatch(/\*\*P01\*\* Estudiante: Busca tutor/);
    expect(spec).toMatch(/\| SUP01 \| MVP y requisitos \| Pagos fuera/);
  });

  test('quita las citas al documento base: la IA que implementa no lo recibe', () => {
    const strip = documents.stripSourceRefs;
    expect(strip('Son metas (§§11, 16–17).')).toBe('Son metas.');
    expect(strip('Viene del **supuesto SBD02** (documento base, §§4.3, 13).')).toBe('Viene del **supuesto SBD02**.');
    expect(strip('Reglas (RN13–RN16; §§7–8.2). Sigue')).toBe('Reglas (RN13–RN16). Sigue');
    expect(strip('Precisión del equipo sobre §§8.2 y 13.2: la toma')).toBe('Precisión del equipo: la toma');
    expect(strip('Reales. Las referencias `§` remiten a *caso.md*. Sigue')).toBe('Reales. Sigue');
    expect(strip('Precio 1,5 y 2 (sin cambios)')).toBe('Precio 1,5 y 2 (sin cambios)');
    const doc = documents.assemble('SPECIFICATION', '# X\n\n## 1. Resumen\nRegla (§3) aplicada según el documento base.', approved);
    expect(doc).not.toMatch(/§\s?\d|documento base/);
  });

  test('la especificación incluye casos de uso y criterios de aceptación; la arquitectura, sus capacidades', () => {
    const spec = documents.assemble('SPECIFICATION', '# X', approved);
    expect(spec).toMatch(/## Anexo G — Casos de uso/);
    expect(spec).toMatch(/## Anexo H — Criterios de aceptación/);
    const arch = documents.assemble('ARCHITECTURE', '# X', approved);
    expect(arch).toMatch(/\| Tareas de fondo \|/);
    expect(spec).toMatch(/## Anexo B — Diagrama entidad-relación/);
    expect(spec).not.toMatch(/erDiagram\n\s+\w+ \{/);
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
