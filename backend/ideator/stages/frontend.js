const { str, arr, strList, withIds, ruleItem } = require('../util');

const COMPONENT_TYPES = ['header', 'nav', 'text', 'form', 'input', 'button', 'list', 'table', 'card', 'image', 'chart', 'modal', 'tabs', 'footer'];

const normEndpoint = (s) => {
  const [m, ...rest] = str(s, 250).split(/\s+/);
  return m && rest.length ? `${m.toUpperCase()} ${rest.join(' ')}` : str(s, 250);
};

/**
 * Etapa 5 — Frontend (EPIC 6, Sprint 8).
 * Pantallas (con roles y mockup de baja fidelidad) + mapa de navegación,
 * coherentes con los endpoints y el alcance del MVP.
 */
module.exports = {
  key: 'FRONTEND',
  title: 'Frontend',
  description: 'Pantallas, mockups de baja fidelidad, vistas por rol y mapa de navegación.',
  greeting:
    'Pasemos a las pantallas. Puedo generar la lista de pantallas con sus mockups y el mapa de navegación a partir del MVP y la API (botón "Generar propuesta"). ¿Tu usuario va a usar esto más desde el celular o desde el computador?',
  goal:
    'Identificar las pantallas necesarias (coherentes con los endpoints aprobados y con el alcance del MVP: sin funcionalidades no contempladas ni funcionalidades sin pantalla), diferenciar lo que ve cada rol, describir un mockup de baja fidelidad por pantalla y armar el mapa de navegación según el recorrido principal.',
  generatable: true,
  COMPONENT_TYPES,
  schema: `{
  "platform": "web|mobile|both",
  "screens": [{
    "id": "string", "name": "string", "purpose": "string",
    "roles": ["tipos de usuario que la ven"],
    "features": ["ids de features del MVP que cubre"],
    "endpoints": ["GET /api/recurso"],
    "components": [{ "type": "${COMPONENT_TYPES.join('|')}", "label": "qué muestra/hace" }],
    "roleVariants": [{ "role": "tipo de usuario", "differences": "qué ve o puede hacer distinto" }]
  }],
  "navigation": [{ "from": "id pantalla", "to": "id pantalla", "trigger": "acción que lleva de una a otra" }]
}
"components" es el mockup: lista ordenada de arriba hacia abajo. "endpoints" debe usar EXACTAMENTE "MÉTODO ruta" de la API aprobada.`,

  empty() {
    return { platform: 'web', screens: [], navigation: [] };
  },

  normalize(d = {}) {
    const screens = withIds(
      arr(d.screens)
        .map((s) => ({
          id: s.id,
          name: str(s.name, 120),
          purpose: str(s.purpose, 4000),
          roles: strList(s.roles, 80),
          features: strList(s.features, 60),
          endpoints: strList(s.endpoints, 250).map(normEndpoint),
          components: arr(s.components)
            .map((c) => ({
              type: COMPONENT_TYPES.includes(String(c.type).toLowerCase()) ? String(c.type).toLowerCase() : 'text',
              label: str(c.label, 1000),
            }))
            .filter((c) => c.label),
          roleVariants: arr(s.roleVariants)
            .map((v) => ({ role: str(v.role, 80), differences: str(v.differences, 4000) }))
            .filter((v) => v.role),
        }))
        .filter((s) => s.name),
      'scr'
    );
    return {
      platform: ['web', 'mobile', 'both'].includes(d.platform) ? d.platform : 'web',
      screens,
      navigation: arr(d.navigation)
        .map((n) => ({ from: str(n.from, 60), to: str(n.to, 60), trigger: str(n.trigger, 1000) }))
        .filter((n) => n.from && n.to),
    };
  },

  validate(d) {
    const ids = new Set(d.screens.map((s) => s.id));
    const errors = [];
    d.navigation.forEach((n) => {
      if (!ids.has(n.from) || !ids.has(n.to)) errors.push(`La navegación ${n.from} → ${n.to} usa una pantalla que no existe`);
    });
    return errors;
  },

  rules(d, ctx = {}) {
    const items = this.validate(d).map((msg, i) => ruleItem(`fe.error.${i}`, msg));
    if (!d.screens.length) items.push(ruleItem('fe.screens', 'Identificar las pantallas principales'));

    // Se acepta la ruta con o sin el baseUrl de la API (ej: "/api")
    const apiKeys = ctx.API
      ? new Set(ctx.API.endpoints.flatMap((e) => [`${e.method} ${e.path}`, `${e.method} ${ctx.API.baseUrl || ''}${e.path}`]))
      : null;
    const features = ctx.MVP?.features || [];
    const byId = Object.fromEntries(features.map((f) => [f.id, f]));
    const users = ctx.PROBLEM?.targetUsers || [];

    d.screens.forEach((s) => {
      if (!s.components.length) items.push(ruleItem(`fe.${s.id}.mockup`, `La pantalla "${s.name}" no tiene mockup (componentes)`));
      if (apiKeys) {
        s.endpoints.forEach((e) => {
          if (!apiKeys.has(e)) items.push(ruleItem(`fe.${s.id}.ep.${e}`, `"${s.name}" usa "${e}", que no existe en la API aprobada`));
        });
      }
      s.features.forEach((fid) => {
        if (!byId[fid]) {
          if (features.length) items.push(ruleItem(`fe.${s.id}.feat.${fid}`, `"${s.name}" cubre una funcionalidad que no está en el MVP`));
        } else if (!byId[fid].inScope) {
          items.push(ruleItem(`fe.${s.id}.scope.${fid}`, `"${s.name}" implementa "${byId[fid].name}", que está FUERA del MVP`));
        }
      });
    });

    // Cada funcionalidad del MVP debe tener al menos una pantalla
    features
      .filter((f) => f.inScope)
      .forEach((f) => {
        if (d.screens.length && !d.screens.some((s) => s.features.includes(f.id))) {
          items.push(ruleItem(`fe.cover.${f.id}`, `La funcionalidad "${f.name}" del MVP no tiene ninguna pantalla`));
        }
      });

    // Cada endpoint aprobado lo usa alguna pantalla (si no, o sobra en la API o falta su acción en pantalla)
    if (ctx.API && d.screens.length) {
      const used = new Set(d.screens.flatMap((s) => s.endpoints));
      ctx.API.endpoints
        .filter((e) => !used.has(`${e.method} ${e.path}`) && !used.has(`${e.method} ${ctx.API.baseUrl || ''}${e.path}`))
        .forEach((e) =>
          items.push(ruleItem(`fe.unused.${e.method}.${e.path}`, `Ninguna pantalla usa "${e.method} ${e.path}": agrega la acción en la pantalla que corresponda o explica por qué no tiene pantalla`, 'open'))
        );
    }

    // Vistas diferenciadas por rol cuando hay más de un tipo de usuario
    if (users.length > 1 && d.screens.length) {
      const differentiated =
        d.screens.some((s) => s.roleVariants.length) ||
        new Set(d.screens.map((s) => [...s.roles].sort().join('|'))).size > 1;
      if (!differentiated) {
        items.push(ruleItem('fe.roles', `Hay ${users.length} tipos de usuario: indicar qué pantallas/acciones cambian según el rol`));
      }
    }

    // Mapa de navegación
    if (d.screens.length > 1 && !d.navigation.length) items.push(ruleItem('fe.nav', 'Definir el mapa de navegación entre pantallas'));
    if (d.navigation.length) {
      const reachable = new Set(d.navigation.map((n) => n.to));
      d.screens.slice(1).forEach((s) => {
        if (!reachable.has(s.id)) items.push(ruleItem(`fe.${s.id}.orphan`, `No hay cómo llegar a la pantalla "${s.name}"`, 'open'));
      });
    }
    return items;
  },
};
