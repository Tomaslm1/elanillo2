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
    expect(doc).toMatch(/Cómo usar este documento/);
    expect(doc).toMatch(/## Anexo J — Supuestos/);
    expect(doc).toMatch(/## Anexo I — Plan de pruebas/);
    expect(doc).toMatch(/### I.1 Reglas de cobertura/);
    expect(doc).toMatch(/## Anexo A — Funcionalidades, requisitos y reglas de negocio[\s\S]*### A.3 Reglas de negocio/);
    expect(doc).toMatch(/## Anexo C — Casos borde/);
    // El encabezado no anuncia contradicciones posibles entre cuerpo y anexos
    expect(doc).not.toMatch(/si alguna vez difiere|manda la corrección/);
    expect(doc).toMatch(/Cada regla está escrita \*\*una sola vez\*\*/);
    expect(doc.indexOf('Cómo usar')).toBeLessThan(doc.indexOf('## 1. Resumen'));
    // Leyenda e índice antes del cuerpo; anexos en orden de lectura (qué hace → cómo está construido)
    expect(doc.indexOf('## Índice')).toBeLessThan(doc.indexOf('## 1. Resumen'));
    expect(doc).toMatch(/- \[Anexo F — Modelo de datos\]\(#anexo-f--modelo-de-datos\)/);
    const order = ['## Anexo A', '## Anexo B', '## Anexo C', '## Anexo D', '## Anexo E', '## Anexo F', '## Anexo G', '## Anexo H', '## Anexo I', '## Anexo J', '## Anexo K'].map((h) => doc.indexOf(h));
    expect(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]))).toBe(true);
  });

  test('la arquitectura no duplica los contratos de la especificación (una sola fuente de verdad)', () => {
    const doc = documents.assemble('ARCHITECTURE', 'Sin título', approved);
    expect(doc.startsWith('> **Cómo usar este documento')).toBe(true);
    expect(doc).not.toMatch(/Pruebas unitarias y funcionales/);
    expect(doc).not.toMatch(/CREATE TABLE/);
    expect(doc).not.toMatch(/\| Supuesto \|/);
    expect(doc).toMatch(/## Anexo N — Capacidades del sistema/);
    // Los anexos de la arquitectura no repiten las letras de la especificación (A–K)
    expect(doc).not.toMatch(/^## Anexo [A-K]\b/m);
    expect(doc).toMatch(/## Anexo Q — Contratos que viven en la Especificación[\s\S]*Anexo F \(Especificación\)[\s\S]*Anexo G \(Especificación\)[\s\S]*Anexo J \(Especificación\)/);
  });

  test('los pasos del recorrido se citan como R01, R02… en el anexo y en lo que recibe la IA (no chocan con otros códigos)', () => {
    const conP = { ...approved, MVP: { ...approved.MVP, data: { ...approved.MVP.data, mainFlow: approved.MVP.data.mainFlow.map((s, i) => ({ ...s, id: `P0${i + 1}` })) } } };
    const spec = documents.assemble('SPECIFICATION', '# X', conP);
    const j0 = spec.slice(spec.indexOf('### A.0'), spec.indexOf('### A.1'));
    expect(j0).toMatch(/1\. \*\*R01\*\* /);
    expect(j0).not.toMatch(/\bP0\d\b/);
    const [, user] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, conP);
    expect(user.content).toContain('"id":"R01"');
    expect(user.content).not.toContain('"id":"P01"');
    // No muta lo aprobado
    expect(conP.MVP.data.mainFlow[0].id).toBe('P01');
  });

  test('las decisiones de la revisión final (Anexo K) no citan secciones del caso del cliente', () => {
    const issues = [
      { message: 'Diego puede cambiar sus avisos, pero la ficha no muestra su preferencia. (secciones 5 y 8)', fixes: [{ stage: 'API', change: 'Devolver la preferencia según la sección 8.' }] },
      { message: 'No se sabe quién recibe la reposición. (sección 8, Calcular reposición y fin de pauta)', fixes: [] },
    ];
    const spec = documents.assemble('SPECIFICATION', '# X', approved, issues);
    const anexoI = spec.slice(spec.indexOf('## Anexo K'));
    // Si hay decisiones de la revisión, el encabezado lo dice
    expect(spec).toMatch(/El Anexo K \(Especificación\) agrega decisiones de la revisión final/);
    expect(anexoI).not.toMatch(/secci[oó]n(es)?\s+\d/i);
    expect(anexoI).toContain('1. Diego puede cambiar sus avisos, pero la ficha no muestra su preferencia.');
    expect(anexoI).toContain('**API:** Devolver la preferencia.');
    // La arquitectura avisa que el Anexo K puede agregar tablas o endpoints a los conteos
    const arch = documents.assemble('ARCHITECTURE', '# X', approved, issues);
    expect(arch).toMatch(/endpoints bajo `[^`]+`, más lo que agreguen las decisiones de la revisión final del Anexo K \(Especificación\)/);
  });

  test('el patrón elegido no contradice a los proveedores concretos aprobados', () => {
    const { SCENARIOS } = require('../ideator/architectureScenarios');
    const conEscenario = { ...approved, ARCHITECTURE: { ...approved.ARCHITECTURE, data: { ...approved.ARCHITECTURE.data, selectedId: SCENARIOS[0].id } } };
    const arch = documents.assemble('ARCHITECTURE', '# X', conEscenario);
    expect(arch).toMatch(/\*\*Elegida: [^*]+\.\*\* Es el patrón general;[^.]*mandan sobre el nombre del patrón/);
    // El escenario nuevo se nombra sin el proveedor de IA ni la etiqueta del catálogo
    const nuevo = SCENARIOS.find((x) => x.isNew);
    const conNuevo = { ...approved, ARCHITECTURE: { ...approved.ARCHITECTURE, data: { ...approved.ARCHITECTURE.data, selectedId: nuevo.id } } };
    const archNuevo = documents.assemble('ARCHITECTURE', '# X', conNuevo);
    expect(archNuevo).toContain('**Elegida: Monolito modular multicliente.**');
    expect(archNuevo).not.toMatch(/IA gestionada|escenario nuevo/);
  });

  test('el cuerpo explica (guía, diagramas, FHIR, glosario) y la arquitectura no repite la especificación', () => {
    const [spec] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved);
    const [guide] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved, 'guide');
    const [arch] = documents.buildDocumentMessages('ARCHITECTURE', { name: 'P' }, approved);
    expect(spec.content).toMatch(/unos 12\.000 caracteres/);
    expect(arch.content).toMatch(/unos 16\.000 caracteres/);
    expect(arch.content).toMatch(/NO repitas la Especificación del producto/);
    expect(spec.content).not.toMatch(/NO repitas la Especificación del producto/);
    expect(spec.content).toMatch(/El cuerpo NO tiene secciones para casos de uso/);
    // La guía continúa la numeración del panorama y pide diagramas de estados, ejemplos, parámetros, FHIR y glosario
    const mainCount = (spec.content.match(/^## \d+\./gm) || []).length;
    expect(guide.content).toMatch(new RegExp(`## ${mainCount + 1}\\. Cómo funciona el producto`));
    expect(guide.content).toMatch(/stateDiagram-v2/);
    expect(guide.content).toMatch(/HL7 FHIR/);
    expect(guide.content).toMatch(/Glosario/);
    expect(guide.content).not.toMatch(/^# /m);
    // La arquitectura responde las preguntas de diseño y compara alternativas en su anexo
    expect(arch.content).toMatch(/¿dónde se ejecutan las tareas cuando nadie tiene abierta la app\?/);
    expect(arch.content).toMatch(/Flujos críticos de punta a punta/);
    expect(documents.documentJobs({ name: 'P' }, approved).map((j) => `${j.kind}:${j.part}`)).toEqual(['SPECIFICATION:main', 'SPECIFICATION:guide', 'ARCHITECTURE:main']);
    // Sin secciones que solo remiten a un anexo: esos temas van en el mapa fijo
    expect(spec.content).not.toMatch(/## \d+\. (Casos de uso|Requisitos y reglas|Integraciones|Casos borde|Modelo de datos|Servicios \/ API|Interfaz|Criterios de aceptación)/);
    expect(arch.content).toMatch(/## 12\. Pasos para levantar/);
    // Un supuesto solo se cita si contiene la decisión
    expect(spec.content).toMatch(/Cita un supuesto[^.]*solo si SU texto contiene esa misma decisión/);
  });

  test('el formato de error por defecto no se agrega si la API aprobada ya define el suyo (en cualquier parte)', () => {
    const plain = documents.assemble('SPECIFICATION', '# X', approved);
    expect(plain).toContain('IDENTIFICADOR_ESTABLE');
    const api = JSON.parse(JSON.stringify(approved.API));
    api.data.assumptions = [...(api.data.assumptions || []), { id: 'API-S02', text: 'Un error devuelve un objeto con codigo, mensaje y detalles.', confirmed: true }];
    expect(documents.assemble('SPECIFICATION', '# X', { ...approved, API: api })).not.toContain('IDENTIFICADOR_ESTABLE');
    const api2 = JSON.parse(JSON.stringify(approved.API));
    api2.data.endpoints[0].description = `${api2.data.endpoints[0].description || ''} Si falla devuelve {"codigo":"x","mensaje":"y"}.`;
    expect(documents.assemble('SPECIFICATION', '# X', { ...approved, API: api2 })).not.toContain('IDENTIFICADOR_ESTABLE');
  });

  test('los códigos que citan los anexos y nadie define se piden uno por uno en Datos de prueba', () => {
    const mvp = JSON.parse(JSON.stringify(approved.MVP));
    mvp.data.acceptanceCriteria = [...(mvp.data.acceptanceCriteria || []), { id: 'CA99', description: 'Abrir la toma de E06 con MED01 y repetir', expected: 'Un solo efecto' }];
    const [sys] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, { ...approved, MVP: mvp });
    expect(sys.content).toMatch(/defínelos TODOS en «Datos de prueba»[^\n]*\bE06, MED01\./);
    const [arch] = documents.buildDocumentMessages('ARCHITECTURE', { name: 'P' }, { ...approved, MVP: mvp });
    expect(arch.content).not.toMatch(/defínelos TODOS/);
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
    expect(spec).toMatch(/### A.3 Reglas de negocio\n\n- \*\*rn_1\*\* Un bloque solo puede reservarse una vez/);
    expect(spec).toMatch(/### I.1 Reglas de cobertura[\s\S]*\| Reglas de negocio \| Unitaria \| Por cada regla RN del Anexo A.3/);
    const arch = documents.assemble('ARCHITECTURE', '# X', { ...approved, ARCHITECTURE: { number: 1, data: getStage('ARCHITECTURE').normalize(F.ARCHITECTURE_AI) } });
    expect(arch).not.toMatch(/\| Ambientes \|  \|/);
    expect(arch).toMatch(/## Anexo M — Identidad, sesión y autorización[\s\S]*### M.2 Sesión\n\nJWT corto \+ refresh/);
    const [sys] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved);
    expect(spec).toMatch(/## Dónde está cada cosa[\s\S]*\| Funcionalidades, recorrido, requisitos y reglas de negocio \| Anexo A \|/);
    expect(spec.match(/^## Dónde está cada cosa/gm)).toHaveLength(1);
    expect(spec.indexOf('## Dónde está cada cosa')).toBeLessThan(spec.indexOf('## Anexo A'));
    // Requisitos no funcionales: sección propia solo si el MVP no los trae (si los trae, Anexo A.5)
    expect(sys.content).toMatch(/Requisitos no funcionales \(transcribe/);
    const mvp = JSON.parse(JSON.stringify(approved.MVP));
    mvp.data.requirements = { ...(mvp.data.requirements || {}), nonFunctional: [{ id: 'RNF01', category: 'rendimiento', description: 'Responde rápido', metric: 'p95 < 2 s' }] };
    const [withNfr] = documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, { ...approved, MVP: mvp });
    expect(withNfr.content).not.toMatch(/Requisitos no funcionales \(transcribe/);
    expect(documents.assemble('SPECIFICATION', '# X', { ...approved, MVP: mvp })).toMatch(/\| Requisitos no funcionales \| Anexo A\.5 \|/);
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
    expect(sql).toMatch(/-- cita\n-- Reglas: Una cita por bloque[^\n]*\n(-- [^\n]*\n)*CREATE TABLE "cita"/);
    // Qué significan las reglas se dice una sola vez, al inicio, y no en cada tabla
    expect(sql.match(/se SUMAN/g)).toHaveLength(1);
    expect(sql.indexOf('se SUMAN')).toBeLessThan(sql.indexOf('CREATE TABLE'));
    expect(sql).toMatch(/EXCLUDE USING gist/);
    expect(sql).toMatch(/"estado" TEXT NOT NULL CHECK \("estado" IN \('pendiente', 'confirmada'\)\)/);
    expect(sql).toMatch(/"inicio" TIMESTAMPTZ\(3\)/);
    const sinValores = getStage('DATABASE').normalize({ entities: [{ name: 'x', attributes: [{ name: 'id', type: 'UUID', primaryKey: true }, { name: 'tipo', type: 'ENUM' }] }] });
    const item = getStage('DATABASE').rules(sinValores).find((i) => i.id === 'rule:db.enumValues');
    expect(item).toMatchObject({ type: 'open' });
    expect(item.label).toMatch(/x\.tipo/);
  });

  test('requisitos no funcionales: se registran con métrica y salen en el Anexo A.5; los títulos no arrastran instrucciones', () => {
    const mvp = getStage('MVP').normalize({ ...F.MVP, requirements: { ...F.MVP.requirements, nonFunctional: [{ id: 'RNF01', category: 'rendimiento', description: 'Carga rápida', metric: 'p95 < 2 s' }] } });
    expect(mvp.requirements.nonFunctional).toEqual([expect.objectContaining({ id: 'RNF01', metric: 'p95 < 2 s' })]);
    const spec = documents.assemble('SPECIFICATION', '# X\n\n## 9. Reglas de negocio (agrúpalas; no copies)\nTexto', { ...approved, MVP: { number: 1, data: mvp } });
    expect(spec).toMatch(/### A.5 Requisitos no funcionales[\s\S]*\| RNF01 \| rendimiento \| Carga rápida \| p95 < 2 s \|/);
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
    expect(spec).toMatch(/\| CB36 \| Otro \| Cambio de hora \| Una sola toma \|/);
    expect(spec).toMatch(/\*\*R01\*\* Estudiante: Busca tutor/);
    expect(spec).toMatch(/\| SUP01 \| MVP y requisitos \| Pagos fuera/);
  });

  test('ningún texto descriptivo se corta en silencio: queda marcado y la etapa no se puede aprobar', () => {
    const api = getStage('API');
    const largo = 'regla '.repeat(1000);
    const d = api.normalize({ ...F.API, endpoints: F.API.endpoints.map((e, i) => (i ? e : { ...e, summary: largo })) });
    expect(d.endpoints[0].summary).toMatch(/\[TEXTO CORTADO: resumir\]$/);
    expect(api.rules(d)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'rule:texto.cortado', type: 'blocking' })]));
    const normal = api.normalize({ ...F.API, endpoints: F.API.endpoints.map((e, i) => (i ? e : { ...e, summary: 'x'.repeat(2000) })) });
    expect(normal.endpoints[0].summary).toHaveLength(2000);
    expect(api.rules(normal).some((r) => r.id === 'rule:texto.cortado')).toBe(false);
  });

  test('el SQL se puede ejecutar: DEFAULT de texto entre comillas, números y funciones tal cual', () => {
    const { sqlSchema } = require('../ideator/diagrams');
    const db = getStage('DATABASE').normalize({ entities: [{ name: 't', attributes: [
      { name: 'id', type: 'UUID', primaryKey: true, default: 'gen_random_uuid()' },
      { name: 'estado', type: 'VARCHAR(20)', default: 'activo' },
      { name: 'zona', type: 'VARCHAR(60)', default: "'America/Santiago'" },
      { name: 'n', type: 'INTEGER', default: '0' },
      { name: 'ok', type: 'BOOLEAN', default: 'false' },
    ] }] });
    const sql = sqlSchema(db);
    expect(sql).toMatch(/DEFAULT gen_random_uuid\(\)/);
    expect(sql).toMatch(/"estado" VARCHAR\(20\) NOT NULL DEFAULT 'activo'/);
    expect(sql).toMatch(/DEFAULT 'America\/Santiago'/);
    expect(sql).toMatch(/DEFAULT 0\b/);
    expect(sql).toMatch(/DEFAULT false/);
  });

  test('el limpiador no rompe comandos y traduce nombres de campos internos', () => {
    const strip = documents.stripSourceRefs;
    expect(strip('Ejecutar cp .env.example .env y luego npm i .')).toBe('Ejecutar cp .env.example .env y luego npm i.');
    expect(strip('Ver operations.deployment.')).toBe('Ver el procedimiento de despliegue (Arquitectura, Anexo O).');
  });

  test('la revisión final prioriza los vacíos que obligarían a inventar, con una decisión concreta', () => {
    const [sys] = require('../ideator/consistency').buildConsistencyMessages({ name: 'P', brief: 'caso' }, approved);
    expect(sys.content).toMatch(/OBLIGARÍAN A QUIEN IMPLEMENTE A INVENTAR/);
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
    expect(spec).toMatch(/## Anexo B — Casos de uso/);
    expect(spec).toMatch(/## Anexo D — Criterios de aceptación/);
    const arch = documents.assemble('ARCHITECTURE', '# X', approved);
    expect(arch).toMatch(/### N.2 Tareas de fondo/);
    expect(spec).toMatch(/### H.2 Mapa de navegación\n\n```mermaid\nflowchart LR[\s\S]*```\n\n\| Desde \| Hacia \| Cuándo \|/);
    const open = [{ severity: 'warning', message: 'Agregar el id del tratamiento a las alertas', fixes: [{ stage: 'API', change: 'Incluir tratamiento_id' }] }];
    const withOpen = documents.assemble('SPECIFICATION', '# X', approved, open);
    expect(withOpen).toMatch(/## Anexo K — Decisiones de la revisión final[\s\S]*1\. Agregar el id del tratamiento[\s\S]*Decisión a implementar[\s\S]*\*\*API:\*\* Incluir tratamiento_id/);
    expect(spec).toMatch(/terminó sin contradicciones ni vacíos pendientes/);
    const messages = documents.buildDocumentMessages('ARCHITECTURE', { name: 'P' }, approved);
    expect(messages[0].content).toMatch(/N capacidades \(archivos, tareas de fondo, notificaciones/);
    expect(arch).toMatch(/## Dónde está cada cosa[\s\S]*\| Archivos, tareas de fondo, avisos, IA, documentos, concurrencia y protección de datos \| Anexo N \|/);
    expect(documents.buildDocumentMessages('SPECIFICATION', { name: 'P' }, approved)[0].content).toMatch(/Datos de prueba/);
  });

  test('los casos de uso y criterios de funcionalidades fuera del MVP se nombran en una línea, sin detallarlos', () => {
    const mvp = approved.MVP.data;
    const fuera = { id: 'F99', name: 'Beneficios', priority: 'WONT', description: 'Fuera' };
    const conFuera = {
      ...approved,
      MVP: {
        ...approved.MVP,
        data: {
          ...mvp,
          features: [...mvp.features, fuera],
          useCases: [...(mvp.useCases || []), { code: 'CU99', name: 'Ver beneficios', featureId: 'F99', actor: 'X', steps: ['a'], result: 'b' }],
          acceptanceCriteria: [...(mvp.acceptanceCriteria || []), { code: 'CA99', featureId: 'F99', criterion: 'Ver ofertas', expected: 'Lista' }],
        },
      },
    };
    const spec = documents.assemble('SPECIFICATION', '# X', conFuera);
    expect(spec).not.toMatch(/#### CU99/);
    expect(spec).not.toMatch(/\| CA99 \|/);
    expect(spec).toContain('- **CU99** Ver beneficios');
    expect(spec).toContain('- **CA99** Ver ofertas');
  });

  test('el prompt de los documentos pide la sección de estrategia de pruebas', () => {
    const [sys] = documents.buildDocumentMessages('SPECIFICATION', { name: 'X' }, approved);
    expect(sys.content).toMatch(/Estrategia de pruebas/);
    const [sysArch] = documents.buildDocumentMessages('ARCHITECTURE', { name: 'X' }, approved);
    expect(sysArch.content).toMatch(/Pruebas automatizadas y CI/);
  });
});
