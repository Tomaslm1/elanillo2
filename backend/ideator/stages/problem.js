const { str, arr, strList, withIds, ruleItem } = require('../util');

/**
 * Etapa 1 — Definición del problema (EPIC 3, Sprint 4).
 * Problema, contexto y necesidad + usuarios objetivo + resultados esperados.
 */
module.exports = {
  key: 'PROBLEM',
  title: 'Problema y usuarios',
  description: 'Qué problema resuelves, para quién y cómo sabrás que funcionó.',
  greeting:
    '¡Hola! Partamos por lo más importante: el problema. Cuéntame tu idea como te salga, aunque sea vaga. ¿Qué problema quieres resolver y a quién le pasa?',
  goal:
    'Precisar el problema (qué pasa, en qué contexto y qué necesidad hay detrás), identificar los distintos tipos de usuario objetivo con sus características y expectativas, y definir resultados/métricas de éxito.',
  schema: `{
  "problem": "string — el problema concreto",
  "context": "string — dónde/cuándo ocurre, situación actual",
  "need": "string — la necesidad de fondo que hay que resolver",
  "targetUsers": [{ "id": "string", "name": "tipo de usuario (ej: Estudiante)", "description": "string", "characteristics": ["string"], "expectations": ["string"] }],
  "outcomes": [{ "id": "string", "metric": "qué se mide", "target": "meta concreta (ej: 30% menos de tiempo)", "description": "string" }]
}`,

  empty() {
    return { problem: '', context: '', need: '', targetUsers: [], outcomes: [] };
  },

  normalize(d = {}) {
    return {
      problem: str(d.problem),
      context: str(d.context),
      need: str(d.need),
      targetUsers: withIds(
        arr(d.targetUsers)
          .map((u) => ({
            id: u.id,
            name: str(u.name, 120),
            description: str(u.description),
            characteristics: strList(u.characteristics),
            expectations: strList(u.expectations),
          }))
          .filter((u) => u.name),
        'usr'
      ),
      outcomes: withIds(
        arr(d.outcomes)
          .map((o) => ({ id: o.id, metric: str(o.metric, 4000), target: str(o.target, 4000), description: str(o.description) }))
          .filter((o) => o.metric),
        'out'
      ),
    };
  },

  /** Errores de estructura que impiden guardar (422). */
  validate() {
    return [];
  },

  /** Reglas del sistema → ítems del checklist (bloqueantes o abiertos). */
  rules(d) {
    const items = [];
    if (!d.problem) items.push(ruleItem('problem.problem', 'Definir el problema principal'));
    if (!d.need) items.push(ruleItem('problem.need', 'Definir la necesidad que se busca resolver'));
    if (!d.context) items.push(ruleItem('problem.context', 'Describir el contexto en que ocurre el problema', 'open'));
    if (!d.targetUsers.length) items.push(ruleItem('problem.users', 'Identificar al menos un tipo de usuario objetivo'));
    d.targetUsers.forEach((u) => {
      if (!u.characteristics.length) {
        items.push(ruleItem(`problem.user.${u.id}.char`, `Describir las características del usuario "${u.name}"`));
      }
      if (!u.expectations.length) {
        items.push(ruleItem(`problem.user.${u.id}.exp`, `Definir qué espera el usuario "${u.name}" del producto`));
      }
    });
    if (!d.outcomes.length) items.push(ruleItem('problem.outcomes', 'Definir al menos un resultado esperado / métrica de éxito'));
    d.outcomes.forEach((o) => {
      if (!o.target) items.push(ruleItem(`problem.outcome.${o.id}.target`, `Ponerle una meta medible a "${o.metric}"`, 'open'));
    });
    return items;
  },
};
