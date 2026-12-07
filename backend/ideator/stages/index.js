/**
 * Etapas del Ideator, en orden. Cada módulo define: textos para el
 * frontend, objetivo y esquema JSON para la IA, y las funciones
 * empty / normalize / validate / rules (ver README de ideator/).
 */
const { withAssumptions } = require('../assumptions');

// Todas las etapas comparten el registro de supuestos (ver ideator/assumptions.js)
const STAGES = [
  require('./problem'),
  require('./mvp'),
  require('./database'),
  require('./api'),
  require('./frontend'),
  require('./architecture'),
].map(withAssumptions);

const STAGE_KEYS = STAGES.map((s) => s.key);

function getStage(key) {
  return STAGES.find((s) => s.key === String(key || '').toUpperCase()) || null;
}

function previousKeys(key) {
  return STAGE_KEYS.slice(0, STAGE_KEYS.indexOf(key));
}

module.exports = { STAGES, STAGE_KEYS, getStage, previousKeys };
