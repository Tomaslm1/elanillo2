const { str, arr, bool, strList, ruleItem } = require('../util');
const { SCENARIOS } = require('../architectureScenarios');

/**
 * Compatibilidad entre el escenario elegido y lo ya aprobado (BD, API,
 * frontend). Devuelve [{ level: 'error'|'warning', message }].
 */
function checkCompatibility(scenarioId, ctx = {}) {
  const sc = SCENARIOS.find((s) => s.id === scenarioId);
  if (!sc) return [];
  const issues = [];

  const db = ctx.DATABASE;
  if (db && db.entities.length && sc.dbKind === 'document') {
    const fks = db.entities.reduce((n, e) => n + e.attributes.filter((a) => a.references).length, 0);
    const nm = db.relations.filter((r) => r.type === 'N:M').length;
    if (fks || nm) {
      issues.push({
        level: 'error',
        message: `"${sc.name}" usa una base documental, pero el modelo aprobado es relacional (${fks} FK${nm ? `, ${nm} relación(es) N:M` : ''}).`,
      });
    }
  }

  if (ctx.API && sc.apiStyle && sc.apiStyle !== 'REST') {
    issues.push({ level: 'error', message: `"${sc.name}" usa ${sc.apiStyle}, pero la API aprobada es REST.` });
  }

  const platform = ctx.FRONTEND?.platform;
  if (platform) {
    const needs = platform === 'both' ? ['web', 'mobile'] : [platform];
    needs.forEach((p) => {
      if (!sc.clients.includes(p)) {
        issues.push({ level: 'error', message: `El frontend aprobado es ${p === 'mobile' ? 'móvil' : 'web'}, y "${sc.name}" no contempla ese cliente.` });
      }
    });
  }

  if (sc.id === 'MICROSERVICES' && db && db.entities.length < 6) {
    issues.push({ level: 'warning', message: 'Microservicios para un modelo con pocas entidades suele ser sobreingeniería para un MVP.' });
  }
  return issues;
}

/**
 * Capacidades transversales que la arquitectura debe resolver de forma
 * concreta (archivos, tareas de fondo, avisos, IA, documentos, concurrencia,
 * protección de datos). Si el producto no necesita alguna, se escribe
 * "No aplica" y por qué: así queda explícito y no se olvida.
 */
const CAPABILITIES = {
  files: { label: 'Archivos', ask: 'dónde se guardan los archivos, cómo se autoriza su descarga y cómo se validan (tipo, tamaño)' },
  backgroundJobs: { label: 'Tareas de fondo', ask: 'cómo se ejecutan las tareas programadas o asíncronas sin una pantalla abierta (cola, planificador, reintentos)' },
  notifications: { label: 'Notificaciones', ask: 'cómo se envían los avisos (push, correo, dentro de la app) y qué pasa si fallan' },
  ai: { label: 'IA y servicios externos', ask: 'qué proveedor de IA u otros servicios externos se usan, con qué datos, límites y qué pasa si fallan' },
  documents: { label: 'Documentos y enlaces', ask: 'cómo se generan PDF/reportes/exportaciones y cómo se comparten, vencen o revocan los enlaces' },
  concurrency: { label: 'Concurrencia y versiones', ask: 'cómo se evitan cambios perdidos y operaciones duplicadas (versionado, idempotencia, conflictos)' },
  dataProtection: { label: 'Protección de datos', ask: 'cifrado, respaldo, retención, eliminación de datos y tratamiento de datos sensibles' },
};
const CAPABILITY_KEYS = Object.keys(CAPABILITIES);
const NOT_APPLICABLE = /^no aplica/i;

/**
 * Etapa 6 — Arquitectura (EPIC 7, Sprint 9).
 * La IA evalúa los 5 escenarios del catálogo con justificación basada en el
 * producto, recomienda uno; el usuario selecciona y confirma. Incluye
 * autenticación/autorización y aspectos operacionales.
 */
module.exports = {
  key: 'ARCHITECTURE',
  title: 'Arquitectura',
  description: '5 escenarios evaluados, selección justificada, autenticación, capacidades del sistema y operación.',
  greeting:
    'Hablemos de arquitectura. Voy a evaluar los 5 escenarios disponibles contra lo que ya definimos (botón "Generar propuesta"). ¿Tienen restricciones de presupuesto, equipo o nube (por ejemplo, Azure por la universidad)?',
  goal:
    'Evaluar los 5 escenarios de arquitectura del catálogo con una justificación basada en ESTE producto (usuarios, MVP, datos, API, pantallas), no solo nombres de herramientas; recomendar uno; documentar cómo se valida identidad, sesión/token, SSO y permisos; resolver de forma CONCRETA las capacidades del sistema (archivos, tareas de fondo, notificaciones, IA y servicios externos, generación de documentos y enlaces, concurrencia y versiones, protección de datos), sin frases vagas como "se usará seguridad estándar"; y los aspectos operacionales (Docker, despliegue, variables de entorno, ambientes, observabilidad). Deja cerrados también: el flujo de identidad paso a paso (quién emite y verifica códigos y enlaces, y qué hace el proveedor de identidad), cómo se ejecutan las tareas de operación (comandos, no rutas HTTP), las herramientas fijas de pruebas, CI, migraciones y servicios auxiliares, y dónde corre cada servicio externo. Cada dato fijo (versión, plazo, cifra) se escribe una sola vez.',
  generatable: true,
  checkCompatibility,
  schema: `{
  "evaluations": [{ "scenarioId": "${SCENARIOS.map((s) => s.id).join('|')}", "justification": "por qué sirve o no para ESTE producto", "pros": ["string"], "cons": ["string"], "fitScore": 1 }],
  "recommendedId": "id del escenario recomendado",
  "recommendationReason": "string",
  "auth": { "identity": "cómo se valida la identidad (login, SSO)", "session": "cómo se maneja la sesión/token", "permissions": "cómo se validan permisos/roles en el backend", "sso": "proveedor(es) SSO y flujo" },
  "capabilities": {
${CAPABILITY_KEYS.map((k) => `    "${k}": "${CAPABILITIES[k].ask} — o 'No aplica: <razón>'"`).join(',\n')}
  },
  "operations": {
    "docker": "qué se dockeriza y cómo",
    "deployment": "dónde y cómo se despliega",
    "envVars": [{ "name": "NOMBRE", "description": "para qué" }],
    "environments": ["desarrollo", "staging", "producción"],
    "observability": "logs, métricas, monitoreo y alertas"
  },
  "compatibility": [{ "level": "error|warning", "message": "incompatibilidad con lo ya definido" }]
}
"evaluations" debe incluir los 5 escenarios. fitScore de 1 a 5. NO cambies los stacks del catálogo.`,
  SCENARIOS,
  CAPABILITIES,

  empty() {
    return {
      evaluations: [],
      recommendedId: null,
      recommendationReason: '',
      selectedId: null,
      confirmed: false,
      auth: { identity: '', session: '', permissions: '', sso: '' },
      capabilities: Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, ''])),
      operations: { docker: '', deployment: '', envVars: [], environments: [], observability: '' },
      compatibility: [],
    };
  },

  /**
   * `selectedId`/`confirmed` solo los cambia el usuario (endpoint /select):
   * si `keepSelection` viene, se preservan aunque la IA mande otra cosa.
   */
  normalize(d = {}, keepSelection) {
    const ids = SCENARIOS.map((s) => s.id);
    const evaluations = ids
      .map((id) => arr(d.evaluations).find((e) => e.scenarioId === id))
      .filter(Boolean)
      .map((e) => ({
        scenarioId: e.scenarioId,
        justification: str(e.justification),
        pros: strList(e.pros),
        cons: strList(e.cons),
        fitScore: Math.min(5, Math.max(1, Math.round(Number(e.fitScore) || 1))),
      }));
    const sel = keepSelection || d;
    return {
      evaluations,
      recommendedId: ids.includes(d.recommendedId) ? d.recommendedId : null,
      recommendationReason: str(d.recommendationReason),
      selectedId: ids.includes(sel.selectedId) ? sel.selectedId : null,
      confirmed: Boolean(ids.includes(sel.selectedId) && bool(sel.confirmed)),
      auth: {
        identity: str(d.auth?.identity),
        session: str(d.auth?.session),
        permissions: str(d.auth?.permissions),
        sso: str(d.auth?.sso),
      },
      capabilities: Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, str(d.capabilities?.[k])])),
      operations: {
        docker: str(d.operations?.docker),
        deployment: str(d.operations?.deployment),
        envVars: arr(d.operations?.envVars)
          .map((v) => ({ name: str(v.name, 100).toUpperCase(), description: str(v.description, 4000) }))
          .filter((v) => v.name),
        environments: strList(d.operations?.environments, 1000),
        observability: str(d.operations?.observability),
      },
      compatibility: arr(d.compatibility)
        .map((c) => ({ level: c.level === 'error' ? 'error' : 'warning', message: str(c.message, 4000) }))
        .filter((c) => c.message),
    };
  },

  validate() {
    return [];
  },

  rules(d, ctx = {}) {
    const items = [];
    const evaluated = new Set(d.evaluations.map((e) => e.scenarioId));
    SCENARIOS.forEach((s) => {
      if (!evaluated.has(s.id)) items.push(ruleItem(`arch.eval.${s.id}`, `Evaluar el escenario "${s.name}"`));
    });
    d.evaluations.forEach((e) => {
      if (e.justification.length < 40) {
        items.push(ruleItem(`arch.just.${e.scenarioId}`, `Justificar el escenario ${e.scenarioId} en base al producto (no solo herramientas)`));
      }
    });
    if (!d.recommendedId) items.push(ruleItem('arch.recommended', 'Recomendar uno de los 5 escenarios'));
    if (!d.selectedId || !d.confirmed) items.push(ruleItem('arch.selected', 'Seleccionar y confirmar la arquitectura'));

    const authLabels = { identity: 'cómo se valida la identidad', session: 'cómo se maneja la sesión/token', permissions: 'cómo se validan los permisos', sso: 'la estrategia de SSO' };
    Object.entries(authLabels).forEach(([k, label]) => {
      if (!d.auth[k]) items.push(ruleItem(`arch.auth.${k}`, `Documentar ${label}`));
    });

    CAPABILITY_KEYS.forEach((k) => {
      const v = d.capabilities?.[k] || '';
      if (!v) {
        items.push(ruleItem(`arch.cap.${k}`, `Definir ${CAPABILITIES[k].ask} (o "No aplica" y por qué)`));
      } else if (!NOT_APPLICABLE.test(v) && v.length < 40) {
        items.push(ruleItem(`arch.cap.${k}.vague`, `Concretar "${CAPABILITIES[k].label}": la descripción es demasiado general`, 'open'));
      }
    });

    const ops = d.operations;
    if (!ops.docker) items.push(ruleItem('arch.ops.docker', 'Documentar el uso de Docker'));
    if (!ops.deployment) items.push(ruleItem('arch.ops.deploy', 'Documentar el despliegue'));
    if (!ops.envVars.length) items.push(ruleItem('arch.ops.env', 'Listar las variables de entorno'));
    if (!ops.environments.length) items.push(ruleItem('arch.ops.envs', 'Definir los ambientes (dev, staging, prod)'));
    if (!ops.observability) items.push(ruleItem('arch.ops.obs', 'Documentar la observabilidad (logs, métricas, alertas)'));

    // Coherencia con decisiones previas (reglas del sistema + lo que detecte la IA)
    const target = d.selectedId || d.recommendedId;
    checkCompatibility(target, ctx).forEach((c, i) => {
      items.push(ruleItem(`arch.compat.${i}`, c.message, c.level === 'error' ? 'blocking' : 'open'));
    });
    d.compatibility.forEach((c, i) => {
      items.push(ruleItem(`arch.aicompat.${i}`, c.message, c.level === 'error' ? 'blocking' : 'open'));
    });
    return items;
  },
};
