/**
 * Corrección "parche" desde la revisión final.
 *
 * El chat de una etapa devuelve el JSON COMPLETO de la etapa, así que al pedir
 * una corrección puntual la IA puede reescribir de paso elementos que nadie
 * pidió cambiar (y así aparecen contradicciones nuevas en cada vuelta). Aquí,
 * para las correcciones que vienen de la revisión final:
 *  - en tablas, endpoints y pantallas, un elemento que la corrección no nombra
 *    (por id, nombre o "MÉTODO ruta") queda exactamente como estaba;
 *  - en todas las listas con id, un elemento que la corrección no nombra no se
 *    puede borrar.
 * Los elementos nuevos siempre se aceptan.
 */
const strip = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function mentions(text, keys) {
  const t = strip(text);
  return keys.filter(Boolean).some((k) => {
    const key = strip(k).trim();
    if (key.length < 3) return false;
    // Palabra o ruta completa: "acceso" no calza con "acceso_rol" ni "GET /pacientes/:p" con "GET /pacientes/:p/documentos"
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9_])${esc}(?=$|[^a-z0-9_/])`).test(t);
  });
}

// keep: 'all' = conservar elementos no nombrados (cambios y borrados); 'deletions' = solo impedir borrados
const COLLECTIONS = {
  MVP: [
    { get: (d) => d.features, set: (d, v) => ({ ...d, features: v }), keep: 'deletions', keys: (x) => [x.id, x.name] },
    { get: (d) => d.useCases, set: (d, v) => ({ ...d, useCases: v }), keep: 'deletions', keys: (x) => [x.id, x.code, x.name] },
    { get: (d) => d.acceptanceCriteria, set: (d, v) => ({ ...d, acceptanceCriteria: v }), keep: 'deletions', keys: (x) => [x.id, x.code] },
    { get: (d) => d.edgeCases, set: (d, v) => ({ ...d, edgeCases: v }), keep: 'deletions', keys: (x) => [x.id] },
    ...['functional', 'businessRules', 'integrations', 'nonFunctional'].map((k) => ({
      get: (d) => d.requirements?.[k],
      set: (d, v) => ({ ...d, requirements: { ...(d.requirements || {}), [k]: v } }),
      keep: 'deletions',
      keys: (x) => [x.id, x.name],
    })),
  ],
  DATABASE: [{ get: (d) => d.entities, set: (d, v) => ({ ...d, entities: v }), keep: 'all', keys: (x) => [x.id, x.name] }],
  API: [
    {
      get: (d) => d.endpoints,
      set: (d, v) => ({ ...d, endpoints: v }),
      keep: 'all',
      keys: (x, d) => [x.id, `${x.method} ${x.path}`, `${x.method} ${d.baseUrl || ''}${x.path}`],
    },
  ],
  FRONTEND: [{ get: (d) => d.screens, set: (d, v) => ({ ...d, screens: v }), keep: 'all', keys: (x) => [x.id, x.name] }],
};

/**
 * @returns {{ data: object, kept: string[] }} datos corregidos y los ids que se conservaron tal como estaban
 */
function keepUnmentioned(stageKey, prev, next, text) {
  if (!prev || !next || typeof next !== 'object') return { data: next, kept: [] };
  let data = next;
  const kept = [];
  for (const c of COLLECTIONS[stageKey] || []) {
    const before = Array.isArray(c.get(prev)) ? c.get(prev) : null;
    const after = Array.isArray(c.get(next)) ? c.get(next) : null;
    if (!before || !after) continue;
    const named = (x) => mentions(text, c.keys(x, prev));
    const prevById = new Map(before.filter((x) => x && x.id).map((x) => [x.id, x]));
    const nextIds = new Set(after.filter((x) => x && x.id).map((x) => x.id));
    const merged = after.map((x) => {
      const old = x && prevById.get(x.id);
      if (c.keep === 'all' && old && !named(old) && JSON.stringify(old) !== JSON.stringify(x)) {
        kept.push(old.id);
        return old;
      }
      return x;
    });
    // Lo que la IA borró sin que la corrección lo nombrara vuelve en su posición original
    before.forEach((old, i) => {
      if (!old?.id || nextIds.has(old.id) || named(old)) return;
      kept.push(old.id);
      const prevNeighbor = before.slice(0, i).reverse().find((p) => merged.some((m) => m?.id === p.id));
      const at = prevNeighbor ? merged.findIndex((m) => m?.id === prevNeighbor.id) + 1 : 0;
      merged.splice(at, 0, old);
    });
    data = c.set(data, merged);
  }
  return { data, kept };
}

module.exports = { keepUnmentioned, mentions };
