const { str, arr, bool, strList, withIds, ruleItem, slug } = require('../util');

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const STATUS_CODES = [200, 201, 202, 204, 400, 401, 403, 404, 409, 410, 413, 415, 422, 429, 500, 502, 503];

function param(p) {
  return {
    name: str(p.name, 80),
    type: str(p.type, 60) || 'string',
    required: p.required === undefined ? true : bool(p.required),
    description: str(p.description, 4000),
    validation: str(p.validation, 4000),
  };
}

/** Parámetros de ruta declarados en el path: /proyectos/:id/tareas/:tareaId → ['id','tareaId'] */
function pathParams(path) {
  return (path.match(/:([A-Za-z0-9_]+)/g) || []).map((p) => p.slice(1));
}

const endpointKey = (e) => `${e.method} ${e.path}`;

/**
 * Etapa 4 — Backend y API (EPIC 5, Sprint 7).
 * Especificación de endpoints generada desde el modelo de datos APROBADO.
 */
module.exports = {
  key: 'API',
  title: 'API',
  description: 'Endpoints REST con parámetros, validaciones, permisos y códigos de estado.',
  greeting:
    'Ahora la API. Con el modelo de datos aprobado puedo generar la especificación completa de endpoints (botón "Generar propuesta"). ¿Tienes alguna preferencia de autenticación o de cómo se van a conectar los clientes?',
  goal:
    'Especificar la API REST a partir del modelo de datos aprobado: cada endpoint con método, ruta, operación, parámetros (ruta, query, headers, body) con validaciones, si requiere autenticación (401) y autorización por rol o membresía (403), y todas las respuestas con sus códigos de estado. Para que nadie invente al implementar, cada endpoint deja escrito: los campos de la respuesta 2xx que no son columnas (nombre y significado); un código estable en cada error de negocio 4xx (ej.: 409 `archivo_duplicado`) con su cuerpo si devuelve datos; las cifras de cada 429 (intentos, ventana y por qué clave se cuentan); y el body siempre como objeto con nombres de campo, nunca un valor suelto. Escribe frases completas, sin abreviaturas ni estilo telegráfico, y cita las reglas de negocio por su código (RN…) en vez de reescribirlas.',
  generatable: true,
  METHODS,
  STATUS_CODES,
  schema: `{
  "baseUrl": "/api",
  "auth": { "scheme": "cómo se autentica (ej: JWT en cookie HttpOnly)", "description": "string" },
  "endpoints": [{
    "id": "string", "method": "GET|POST|PUT|PATCH|DELETE", "path": "/recursos/:id", "summary": "operación",
    "entity": "tabla del modelo de datos que maneja (o null)",
    "requiresAuth": true, "roles": ["rol permitido"], "requiresMembership": false,
    "authorization": "regla de autorización en texto (ej: solo el dueño del recurso)",
    "params": {
      "path": [{ "name": "id", "type": "uuid", "required": true, "description": "", "validation": "" }],
      "query": [], "headers": [], "body": []
    },
    "responses": [{ "status": 200, "description": "string" }]
  }]
}
Reglas (el sistema las revisa automáticamente; cúmplelas TODAS en cada endpoint para no generar pendientes bloqueantes):
- "status" solo puede ser uno de: ${STATUS_CODES.join(', ')}.
- Toda respuesta incluye al menos un código 2xx. Un POST que crea un recurso responde 201.
- Si requiresAuth → incluir 401. Si hay roles o requiresMembership → incluir 403. Si requiresAuth es false, roles debe ir vacío y requiresMembership false.
- Si la ruta lleva :id de un recurso que pertenece a alguien (proyecto, cuenta, paciente…) → requiresMembership true o una regla de "authorization" que valide propiedad/membresía, más 404.
- Cada parámetro de la ruta (":p", ":d", …) se documenta en params.path con el mismo nombre.
- POST, PUT y PATCH SIEMPRE documentan params.body (al menos un campo) e incluyen 400 o 422 para errores de validación.
- Cada tabla del modelo de datos aprobado se usa en al menos un endpoint ("entity"), salvo tablas internas que lo justifiquen.`,
  endpointKey,

  empty() {
    return { baseUrl: '/api', auth: { scheme: '', description: '' }, endpoints: [] };
  },

  normalize(d = {}) {
    return {
      baseUrl: str(d.baseUrl, 100) || '/api',
      auth: { scheme: str(d.auth?.scheme, 4000), description: str(d.auth?.description) },
      endpoints: withIds(
        arr(d.endpoints)
          .map((e) => {
            const p = e.params || {};
            let path = str(e.path, 200);
            if (path && !path.startsWith('/')) path = `/${path}`;
            return {
              id: e.id,
              method: String(e.method || '').toUpperCase(),
              path,
              summary: str(e.summary, 4000),
              entity: e.entity ? slug(e.entity) : null,
              requiresAuth: e.requiresAuth === undefined ? true : bool(e.requiresAuth),
              roles: strList(e.roles, 80),
              requiresMembership: bool(e.requiresMembership),
              authorization: str(e.authorization, 4000),
              params: {
                path: arr(p.path).map(param).filter((x) => x.name),
                query: arr(p.query).map(param).filter((x) => x.name),
                headers: arr(p.headers).map(param).filter((x) => x.name),
                body: arr(p.body).map(param).filter((x) => x.name),
              },
              responses: arr(e.responses)
                .map((r) => ({ status: Number(r.status), description: str(r.description, 4000) }))
                .filter((r) => r.status),
            };
          })
          .filter((e) => e.path),
        'ep'
      ),
    };
  },

  validate(d) {
    const errors = [];
    const seen = new Set();
    d.endpoints.forEach((e) => {
      if (!METHODS.includes(e.method)) errors.push(`"${e.method} ${e.path}" tiene un método HTTP inválido`);
      if (seen.has(endpointKey(e))) errors.push(`El endpoint "${endpointKey(e)}" está repetido`);
      seen.add(endpointKey(e));
      e.responses.forEach((r) => {
        if (!STATUS_CODES.includes(r.status)) errors.push(`"${endpointKey(e)}" usa un código de estado no soportado (${r.status})`);
      });
    });
    return errors;
  },

  rules(d, ctx = {}) {
    const items = this.validate(d).map((msg, i) => ruleItem(`api.error.${i}`, msg));
    if (!d.endpoints.length) items.push(ruleItem('api.endpoints', 'Definir los endpoints de la API'));
    if (!d.auth.scheme) items.push(ruleItem('api.auth', 'Definir el esquema de autenticación de la API'));

    const db = ctx.DATABASE;
    const tables = new Set((db?.entities || []).map((t) => t.name));

    d.endpoints.forEach((e) => {
      const k = endpointKey(e);
      const codes = new Set(e.responses.map((r) => r.status));

      if (e.entity && db && !tables.has(e.entity)) {
        items.push(ruleItem(`api.${e.id}.entity`, `"${k}" usa la entidad "${e.entity}", que no existe en el modelo de datos aprobado`));
      }
      if (![...codes].some((c) => c >= 200 && c < 300)) {
        items.push(ruleItem(`api.${e.id}.2xx`, `"${k}" no documenta una respuesta exitosa (2xx)`));
      }
      // Autenticación vs autorización (DoD Sprint 7)
      if (e.requiresAuth && !codes.has(401)) {
        items.push(ruleItem(`api.${e.id}.401`, `"${k}" requiere sesión pero no documenta 401 (no autenticado)`));
      }
      if ((e.roles.length || e.requiresMembership) && !codes.has(403)) {
        items.push(ruleItem(`api.${e.id}.403`, `"${k}" valida rol/membresía pero no documenta 403 (sin permiso)`));
      }
      if (!e.requiresAuth && (e.roles.length || e.requiresMembership)) {
        items.push(ruleItem(`api.${e.id}.authz`, `"${k}" exige rol/membresía pero está marcado como público`));
      }
      // Recursos con :id → validación explícita de membresía/propiedad
      const declared = pathParams(e.path);
      if (declared.length && e.requiresAuth && !e.requiresMembership && !e.authorization) {
        items.push(
          ruleItem(`api.${e.id}.membership`, `"${k}" accede a un recurso por id: debe exigir membresía o explicar cómo valida propiedad`)
        );
      }
      if (declared.length && !codes.has(404)) {
        items.push(ruleItem(`api.${e.id}.404`, `"${k}" recibe un id pero no documenta 404`, 'open'));
      }
      declared.forEach((p) => {
        if (!e.params.path.some((x) => x.name === p)) {
          items.push(ruleItem(`api.${e.id}.param.${p}`, `"${k}" no documenta el parámetro de ruta ":${p}"`));
        }
      });
      if (['POST', 'PUT', 'PATCH'].includes(e.method)) {
        if (!e.params.body.length) items.push(ruleItem(`api.${e.id}.body`, `"${k}" no documenta el body`));
        if (!codes.has(400) && !codes.has(422)) {
          items.push(ruleItem(`api.${e.id}.400`, `"${k}" recibe datos pero no documenta errores de validación (400/422)`));
        }
      }
      if (e.method === 'POST' && !codes.has(201) && !codes.has(200) && !codes.has(202)) {
        items.push(ruleItem(`api.${e.id}.201`, `"${k}" crea un recurso: debería responder 201`, 'open'));
      }
    });

    if (db) {
      db.entities.forEach((t) => {
        if (!d.endpoints.some((e) => e.entity === t.name)) {
          items.push(ruleItem(`api.coverage.${t.name}`, `La tabla "${t.name}" no tiene ningún endpoint`, 'open'));
        }
      });
    }
    return items;
  },
};

module.exports.pathParams = pathParams;
