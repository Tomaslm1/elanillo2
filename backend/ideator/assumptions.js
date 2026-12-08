/**
 * Supuestos — transversal a las 6 etapas.
 *
 * El enunciado pide que Ideator NO asuma arbitrariamente información
 * importante, y en la ExpoPRO hay que mostrar cómo el equipo asume los
 * supuestos necesarios. Por eso todo lo que se da por hecho sin que el
 * usuario lo haya dicho explícitamente queda registrado acá, visible y
 * trazable hasta los documentos finales:
 *
 *  - text:      qué se asume ("Los pagos quedan fuera del MVP")
 *  - reason:    por qué es razonable asumirlo
 *  - impact:    low | medium | high. HIGH = afecta de forma significativa
 *               el modelo de datos, la API, la interfaz o la arquitectura.
 *  - confirmed: si una persona del equipo lo aceptó explícitamente.
 *  - source:    'ai' (lo propuso Ideator) | 'user' (lo agregó el equipo).
 *
 * Regla: un supuesto de impacto ALTO sin confirmar es BLOQUEANTE. Así la
 * IA puede proponer, pero nunca decide sola algo que cambia el producto.
 */
const { str, arr, bool, withIds, ruleItem, code, CUT } = require('./util');

const IMPACTS = ['low', 'medium', 'high'];
const IMPACT_LABEL = { low: 'bajo', medium: 'medio', high: 'alto' };
const MAX_ASSUMPTIONS = 30;

const SCHEMA = `"assumptions": [{ "id": "string", "text": "qué se da por hecho", "reason": "por qué es razonable", "impact": "low|medium|high", "confirmed": false, "source": "ai|user" }]`;

function normalizeAssumptions(list) {
  return withIds(
    arr(list)
      .map((a) => {
        const impact = IMPACTS.includes(String(a?.impact).toLowerCase()) ? String(a.impact).toLowerCase() : 'medium';
        return {
          id: a?.id,
          text: str(a?.text, 4000),
          reason: str(a?.reason, 4000),
          impact,
          confirmed: bool(a?.confirmed),
          source: a?.source === 'user' ? 'user' : 'ai',
        };
      })
      .filter((a) => a.text),
    'sup'
  ).slice(0, MAX_ASSUMPTIONS);
}

function assumptionRules(stageKey, list) {
  return arr(list)
    .filter((a) => a.impact === 'high' && !a.confirmed)
    .map((a) =>
      ruleItem(`${stageKey.toLowerCase()}.assumption.${a.id}`, `Confirmar o corregir el supuesto de impacto alto: "${a.text.slice(0, 120)}"`)
    );
}

/**
 * Agrega `assumptions` a una etapa sin tocar su lógica propia: empty(),
 * normalize() y rules() quedan envueltas. Se llama una vez al cargar las etapas.
 */
function withAssumptions(stage) {
  if (stage.__withAssumptions) return stage;
  const { empty, normalize, rules } = stage;
  stage.empty = function emptyWithAssumptions(...args) {
    return { ...empty.apply(this, args), assumptions: [] };
  };
  stage.normalize = function normalizeWithAssumptions(d = {}, ...rest) {
    return { ...normalize.call(this, d, ...rest), assumptions: normalizeAssumptions(d?.assumptions) };
  };
  stage.rules = function rulesWithAssumptions(d, ...rest) {
    const cut = JSON.stringify(d || {}).includes(CUT.trim())
      ? [ruleItem('texto.cortado', 'Un texto quedó cortado por largo (marca "TEXTO CORTADO"): resúmelo para que quepa completo antes de aprobar')]
      : [];
    return [...rules.call(this, d, ...rest), ...assumptionRules(stage.key, d?.assumptions), ...cut];
  };
  stage.schema = `${stage.schema}\nAdemás, el estado SIEMPRE incluye: { ${SCHEMA} }`;
  stage.__withAssumptions = true;
  return stage;
}

/** Markdown determinístico con los supuestos de las etapas aprobadas (para los documentos finales). */
function assumptionsMarkdown(approved, stages) {
  const rows = [];
  stages.forEach((s) => {
    arr(approved[s.key]?.data?.assumptions).forEach((a) => {
      rows.push(
        `| ${code(a.id) || '—'} | ${s.title} | ${a.text.replace(/\|/g, '/')} | ${(a.reason || '—').replace(/\|/g, '/')} | ${IMPACT_LABEL[a.impact]} | ${a.confirmed ? 'Sí' : 'No'} | ${a.source === 'user' ? 'Equipo' : 'IA (revisado por el equipo)'} |`
      );
    });
  });
  if (!rows.length) return '_No se registraron supuestos: todas las decisiones fueron explícitas._';
  return ['| ID | Área | Supuesto | Justificación | Impacto | Confirmado | Propuesto por |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}

module.exports = { IMPACTS, SCHEMA, normalizeAssumptions, assumptionRules, withAssumptions, assumptionsMarkdown };
