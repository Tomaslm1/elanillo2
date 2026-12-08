const { str, arr, bool, strList, withIds, ruleItem } = require('../util');

const PRIORITIES = ['MUST', 'SHOULD', 'COULD', 'WONT'];

// Categorías de casos borde por las que el sistema SIEMPRE pregunta (DoD Sprint 5)
// (las 6 situaciones que nombra el enunciado del curso)
const EDGE_CATEGORIES = {
  MISSING_DATA: 'falta de información obligatoria',
  INVALID_DATA: 'datos inválidos o con formato incorrecto',
  ACTION_NOT_POSSIBLE: 'una acción que no se puede completar (conflicto, cupo agotado, estado que no lo permite)',
  INSUFFICIENT_PERMISSIONS: 'permisos insuficientes',
  MISSING_RESOURCE: 'recursos inexistentes',
  DEPENDENCY_DOWN: 'dependencias o servicios externos caídos',
};

/**
 * Etapa 2 — MVP, recorrido principal, requisitos y casos borde
 * (EPIC 3, Sprints 4-5).
 */
module.exports = {
  key: 'MVP',
  title: 'MVP y requisitos',
  description: 'Qué entra al MVP, el recorrido principal, casos de uso, requisitos, reglas de negocio, casos borde y criterios de aceptación.',
  greeting:
    'Ahora definamos el MVP. Puedo proponerte uno a partir del problema aprobado (botón "Generar propuesta"), o lo conversamos: si tuvieras que lanzar algo útil en pocas semanas, ¿qué es lo mínimo que tu usuario necesita poder hacer?',
  generatable: true,
  goal:
    'Acotar el MVP (funcionalidades dentro/fuera con prioridad MoSCoW), definir el recorrido principal paso a paso vinculado a esas funcionalidades, describir los CASOS DE USO (actor, precondición, pasos y resultado observable), registrar requisitos funcionales, reglas de negocio, integraciones y requisitos NO funcionales medibles (rendimiento, disponibilidad, seguridad, accesibilidad, compatibilidad: cada uno con su métrica), definir CRITERIOS DE ACEPTACIÓN verificables (qué se prueba y qué resultado se espera), y preguntar ACTIVAMENTE por casos borde: falta de información, datos inválidos, acciones que no se pueden completar, permisos insuficientes, recursos inexistentes y dependencias caídas. Si el documento base ya trae casos de uso (CU…), criterios de aceptación (CA…), requisitos no funcionales (RNF…) o reglas, regístralos fielmente con sus mismos códigos en vez de inventar otros. Deja definido además, como reglas de negocio con su código: (1) QUIÉN recibe cada aviso o notificación, por tipo de aviso (destinatarios, condición, y qué pasa si no hay destinatario); (2) los ESTADOS de cada cosa con ciclo de vida (estados, transiciones permitidas, quién las ejecuta y qué se puede hacer en cada estado); (3) los límites numéricos (plazos, cantidades, tamaños, intentos) con su valor. Si el documento base no lo dice, pregúntalo con tu recomendación.',
  schema: `{
  "features": [{ "id": "string", "name": "string", "description": "string", "inScope": true, "priority": "MUST|SHOULD|COULD|WONT" }],
  "mainFlow": [{ "id": "string", "actor": "tipo de usuario", "action": "qué hace en este paso", "featureId": "id de una feature DENTRO del MVP" }],
  "requirements": {
    "functional": [{ "id": "string", "description": "string", "featureId": "id de feature o null" }],
    "businessRules": [{ "id": "string", "description": "string" }],
    "integrations": [{ "id": "string", "name": "servicio externo", "purpose": "para qué se usa" }],
    "nonFunctional": [{ "id": "código corto (ej: RNF01)", "category": "rendimiento|disponibilidad|seguridad|accesibilidad|compatibilidad|usabilidad|otro", "description": "qué debe cumplirse", "metric": "cómo se mide y con qué umbral (ej: p95 < 2 s con 10 perfiles)" }]
  },
  "edgeCases": [{ "id": "string", "category": "MISSING_DATA|INVALID_DATA|ACTION_NOT_POSSIBLE|INSUFFICIENT_PERMISSIONS|MISSING_RESOURCE|DEPENDENCY_DOWN|OTHER", "scenario": "qué pasa", "expectedBehavior": "cómo debe responder el sistema" }],
  "useCases": [{ "id": "string", "code": "código corto (ej: CU01)", "name": "string", "actor": "tipo de usuario", "preconditions": "string", "steps": ["paso numerado, breve"], "result": "resultado observable", "featureId": "id de feature o null" }],
  "acceptanceCriteria": [{ "id": "string", "code": "código corto (ej: CA01)", "criterion": "qué se verifica (dado / cuando)", "expected": "resultado esperado y observable", "featureId": "id de feature o null" }]
}
Pasos de casos de uso: breves (una línea cada uno). Criterios de aceptación: verificables por una prueba, sin frases vagas.`,
  EDGE_CATEGORIES,

  empty() {
    return {
      features: [],
      mainFlow: [],
      requirements: { functional: [], businessRules: [], integrations: [], nonFunctional: [] },
      edgeCases: [],
      useCases: [],
      acceptanceCriteria: [],
    };
  },

  normalize(d = {}) {
    const req = d.requirements || {};
    const features = withIds(
      arr(d.features)
        .map((f) => {
          const priority = PRIORITIES.includes(String(f.priority).toUpperCase()) ? String(f.priority).toUpperCase() : 'SHOULD';
          return {
            id: f.id,
            name: str(f.name, 150),
            description: str(f.description),
            // WONT = explícitamente fuera del MVP
            inScope: priority === 'WONT' ? false : f.inScope === undefined ? true : bool(f.inScope),
            priority,
          };
        })
        .filter((f) => f.name),
      'feat'
    );
    // Casos de uso y criterios que apuntan a una funcionalidad inexistente quedan sin vincular
    const featureIds = new Set(features.map((f) => f.id));
    const featureRef = (v) => {
      const id = str(v, 60);
      return id && featureIds.has(id) ? id : null;
    };
    return {
      features,
      mainFlow: withIds(
        arr(d.mainFlow)
          .map((s) => ({ id: s.id, actor: str(s.actor, 120), action: str(s.action, 4000), featureId: str(s.featureId, 60) || null }))
          .filter((s) => s.action),
        'step'
      ),
      requirements: {
        functional: withIds(
          arr(req.functional)
            .map((r) => ({ id: r.id, description: str(r.description), featureId: str(r.featureId, 60) || null }))
            .filter((r) => r.description),
          'rf'
        ),
        businessRules: withIds(
          arr(req.businessRules).map((r) => ({ id: r.id, description: str(r.description) })).filter((r) => r.description),
          'rn'
        ),
        nonFunctional: withIds(
          arr(req.nonFunctional)
            .map((r) => ({ id: r.id, category: str(r.category, 40), description: str(r.description), metric: str(r.metric) }))
            .filter((r) => r.description),
          'rnf'
        ),
        integrations: withIds(
          arr(req.integrations).map((r) => ({ id: r.id, name: str(r.name, 150), purpose: str(r.purpose) })).filter((r) => r.name),
          'int'
        ),
      },
      edgeCases: withIds(
        arr(d.edgeCases)
          .map((e) => ({
            id: e.id,
            category: EDGE_CATEGORIES[String(e.category).toUpperCase()] ? String(e.category).toUpperCase() : 'OTHER',
            scenario: str(e.scenario),
            expectedBehavior: str(e.expectedBehavior),
          }))
          .filter((e) => e.scenario),
        'cb'
      ),
      useCases: withIds(
        arr(d.useCases)
          .map((u) => ({
            id: u.id,
            code: str(u.code, 60),
            name: str(u.name, 200),
            actor: str(u.actor, 120),
            preconditions: str(u.preconditions, 4000),
            steps: strList(u.steps, 2000),
            result: str(u.result, 4000),
            featureId: featureRef(u.featureId),
          }))
          .filter((u) => u.name),
        'uc'
      ),
      acceptanceCriteria: withIds(
        arr(d.acceptanceCriteria)
          .map((c) => ({
            id: c.id,
            code: str(c.code, 60),
            criterion: str(c.criterion, 4000),
            expected: str(c.expected, 4000),
            featureId: featureRef(c.featureId),
          }))
          .filter((c) => c.criterion),
        'ca'
      ),
    };
  },

  validate(d) {
    const errors = [];
    const ids = new Set(d.features.map((f) => f.id));
    d.mainFlow.forEach((s, i) => {
      if (s.featureId && !ids.has(s.featureId)) errors.push(`El paso ${i + 1} del recorrido apunta a una funcionalidad que no existe`);
    });

    return errors;
  },

  rules(d) {
    const items = [];
    const inScope = d.features.filter((f) => f.inScope);
    const byId = Object.fromEntries(d.features.map((f) => [f.id, f]));

    if (!inScope.length) items.push(ruleItem('mvp.scope', 'Definir el alcance del MVP: al menos una funcionalidad dentro'));
    if (d.features.length && d.features.every((f) => f.inScope)) {
      items.push(ruleItem('mvp.outOfScope', 'Explicitar qué queda FUERA del MVP', 'open'));
    }

    if (!d.mainFlow.length) items.push(ruleItem('mvp.flow', 'Definir el recorrido principal del usuario (paso a paso)'));
    d.mainFlow.forEach((s, i) => {
      if (!s.featureId) {
        items.push(ruleItem(`mvp.flow.${s.id}.link`, `Vincular el paso ${i + 1} del recorrido a una funcionalidad del MVP`, 'open'));
      } else if (byId[s.featureId] && !byId[s.featureId].inScope) {
        items.push(
          ruleItem(`mvp.flow.${s.id}.scope`, `El paso ${i + 1} del recorrido usa "${byId[s.featureId].name}", que está fuera del MVP`)
        );
      }
    });

    if (!d.requirements.functional.length) items.push(ruleItem('mvp.rf', 'Registrar los requisitos funcionales'));
    inScope.forEach((f) => {
      if (!d.requirements.functional.some((r) => r.featureId === f.id)) {
        items.push(ruleItem(`mvp.rf.${f.id}`, `Detallar requisitos funcionales de "${f.name}"`, 'open'));
      }
    });
    if (!d.requirements.businessRules.length) {
      items.push(ruleItem('mvp.rn', 'Identificar reglas de negocio (o confirmar que no hay)', 'open'));
    }

    Object.entries(EDGE_CATEGORIES).forEach(([cat, label]) => {
      if (!d.edgeCases.some((e) => e.category === cat)) {
        items.push(ruleItem(`mvp.edge.${cat}`, `Definir qué pasa ante ${label} (caso borde)`));
      }
    });
    d.edgeCases.forEach((e) => {
      if (!e.expectedBehavior) {
        items.push(ruleItem(`mvp.edge.${e.id}.behavior`, `Definir el comportamiento esperado para: "${e.scenario.slice(0, 60)}"`, 'open'));
      }
    });

    // Casos de uso y criterios de aceptación: la especificación final los necesita
    const useCases = arr(d.useCases);
    const criteria = arr(d.acceptanceCriteria);
    if (!useCases.length) items.push(ruleItem('mvp.uc', 'Describir los casos de uso del MVP (actor, pasos y resultado)'));
    useCases.forEach((u) => {
      if (!u.steps.length || !u.result) {
        items.push(ruleItem(`mvp.uc.${u.id}.detail`, `Completar los pasos y el resultado del caso de uso "${u.name.slice(0, 60)}"`, 'open'));
      }
    });
    if (!criteria.length) items.push(ruleItem('mvp.ca', 'Definir criterios de aceptación verificables del MVP'));
    criteria.forEach((c) => {
      if (!c.expected) items.push(ruleItem(`mvp.ca.${c.id}.expected`, `Definir el resultado esperado del criterio "${c.criterion.slice(0, 60)}"`, 'open'));
    });
    inScope
      .filter((f) => f.priority === 'MUST')
      .forEach((f) => {
        if (useCases.length && !useCases.some((u) => u.featureId === f.id)) {
          items.push(ruleItem(`mvp.uc.feat.${f.id}`, `Describir un caso de uso para "${f.name}"`, 'open'));
        }
        if (criteria.length && !criteria.some((c) => c.featureId === f.id)) {
          items.push(ruleItem(`mvp.ca.feat.${f.id}`, `Definir criterios de aceptación para "${f.name}"`, 'open'));
        }
      });
    return items;
  },
};
