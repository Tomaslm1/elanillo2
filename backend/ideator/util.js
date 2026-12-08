const crypto = require('crypto');

/** Id corto y legible para elementos dentro del JSON de una etapa. */
function shortId(prefix = 'i') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

const str = (v, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).trim().slice(0, max));
const arr = (v) => (Array.isArray(v) ? v : []);
const bool = (v) => v === true || v === 'true';
const strList = (v, max = 500) => arr(v).map((x) => str(x, max)).filter(Boolean);

/** Asegura que cada elemento tenga un id único (los que vienen de la IA a veces no lo traen). */
function withIds(list, prefix) {
  const seen = new Set();
  return list.map((item) => {
    let id = str(item.id, 60);
    if (!id || seen.has(id)) id = shortId(prefix);
    seen.add(id);
    return { ...item, id };
  });
}

const slug = (s) =>
  str(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/** Ítem de checklist generado por una regla del sistema (siempre se recalcula). */
function ruleItem(key, label, type = 'blocking') {
  return { id: `rule:${key}`, label, type, status: 'pending', source: 'rule' };
}

/** Código legible que el equipo usa para citar (API01, CB36, SBD02, BORDE-ANEXOS); '' si es un id interno generado. */
function code(id) {
  const s = String(id || '');
  return /^[A-Z][A-Z0-9]*(?:[-_][A-Z0-9]+)*$/.test(s) && /[0-9]|-/.test(s) ? s : '';
}

module.exports = { shortId, str, arr, bool, strList, withIds, slug, ruleItem, code };
