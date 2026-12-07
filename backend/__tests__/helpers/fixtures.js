/**
 * Datos de ejemplo VÁLIDOS para cada etapa (proyecto ficticio "TutorMatch":
 * conecta estudiantes con tutores). Cumplen todas las reglas bloqueantes,
 * así los tests pueden aprobar cada etapa. Las respuestas de la IA se
 * simulan devolviendo estos objetos.
 */
const PROBLEM = {
  problem: 'Los estudiantes no encuentran tutores confiables para ramos específicos a tiempo antes de las pruebas.',
  context: 'Universidades en Chile; hoy se coordina por grupos de WhatsApp y recomendaciones.',
  need: 'Encontrar y agendar un tutor verificado para un ramo en menos de 24 horas.',
  targetUsers: [
    { id: 'usr_est', name: 'Estudiante', description: 'Pregrado', characteristics: ['Poco tiempo', 'Usa el celular'], expectations: ['Encontrar tutor rápido'] },
    { id: 'usr_tut', name: 'Tutor', description: 'Ayudante o egresado', characteristics: ['Domina ramos'], expectations: ['Llenar su agenda'] },
  ],
  outcomes: [{ id: 'out_1', metric: 'Tiempo hasta agendar', target: 'Menos de 24 horas', description: '' }],
};

const MVP = {
  features: [
    { id: 'feat_buscar', name: 'Buscar tutores por ramo', description: '', inScope: true, priority: 'MUST' },
    { id: 'feat_agendar', name: 'Agendar sesión', description: '', inScope: true, priority: 'MUST' },
    { id: 'feat_pagos', name: 'Pagos en línea', description: '', inScope: false, priority: 'WONT' },
  ],
  mainFlow: [
    { id: 'step_1', actor: 'Estudiante', action: 'Busca un ramo', featureId: 'feat_buscar' },
    { id: 'step_2', actor: 'Estudiante', action: 'Agenda con un tutor', featureId: 'feat_agendar' },
  ],
  requirements: {
    functional: [
      { id: 'rf_1', description: 'Filtrar tutores por ramo', featureId: 'feat_buscar' },
      { id: 'rf_2', description: 'Reservar un bloque libre', featureId: 'feat_agendar' },
    ],
    businessRules: [{ id: 'rn_1', description: 'Un bloque solo puede reservarse una vez' }],
    integrations: [],
  },
  edgeCases: [
    { id: 'cb_1', category: 'MISSING_DATA', scenario: 'Búsqueda sin ramo', expectedBehavior: 'Pedir el ramo' },
    { id: 'cb_2', category: 'INSUFFICIENT_PERMISSIONS', scenario: 'Estudiante intenta editar agenda de tutor', expectedBehavior: '403' },
    { id: 'cb_3', category: 'MISSING_RESOURCE', scenario: 'Tutor eliminado', expectedBehavior: '404 y sugerir otros' },
    { id: 'cb_4', category: 'DEPENDENCY_DOWN', scenario: 'Correo caído', expectedBehavior: 'Reintentar y avisar' },
    { id: 'cb_5', category: 'INVALID_DATA', scenario: 'Fecha de sesión en el pasado', expectedBehavior: '422 con el campo inválido' },
    { id: 'cb_6', category: 'ACTION_NOT_POSSIBLE', scenario: 'Bloque ya reservado por otro estudiante', expectedBehavior: '409 y mostrar otros bloques' },
  ],
  useCases: [
    { id: 'uc_1', code: 'CU01', name: 'Buscar un tutor', actor: 'Estudiante', preconditions: 'Sesión iniciada', steps: ['Elige un ramo', 'Ve los tutores disponibles'], result: 'Lista de tutores del ramo', featureId: 'feat_buscar' },
    { id: 'uc_2', code: 'CU02', name: 'Agendar una sesión', actor: 'Estudiante', preconditions: 'Tutor con bloques libres', steps: ['Elige un bloque', 'Confirma'], result: 'Sesión reservada', featureId: 'feat_agendar' },
  ],
  acceptanceCriteria: [
    { id: 'ca_1', code: 'CA01', criterion: 'Buscar "Cálculo" con tutores cargados', expected: 'Aparecen solo tutores de Cálculo', featureId: 'feat_buscar' },
    { id: 'ca_2', code: 'CA02', criterion: 'Dos estudiantes reservan el mismo bloque', expected: 'El segundo recibe 409', featureId: 'feat_agendar' },
  ],
};

const DATABASE = {
  entities: [
    {
      id: 'ent_users',
      name: 'users',
      description: '',
      attributes: [
        { name: 'id', type: 'UUID', primaryKey: true, required: true },
        { name: 'email', type: 'VARCHAR(255)', unique: true, required: true },
        { name: 'role', type: 'ENUM', required: true },
      ],
      indexes: [],
    },
    {
      id: 'ent_sessions',
      name: 'sessions',
      description: '',
      attributes: [
        { name: 'id', type: 'UUID', primaryKey: true, required: true },
        { name: 'student_id', type: 'UUID', required: true, references: { entity: 'users', attribute: 'id' }, onDelete: 'CASCADE' },
        { name: 'starts_at', type: 'TIMESTAMP', required: true },
      ],
      indexes: [{ columns: ['student_id'], unique: false }],
    },
  ],
  relations: [{ from: 'users', to: 'sessions', type: '1:N', description: 'agenda' }],
};

const API = {
  baseUrl: '/api',
  auth: { scheme: 'JWT en cookie HttpOnly', description: '' },
  endpoints: [
    {
      id: 'ep_list', method: 'GET', path: '/tutors', summary: 'Buscar tutores', entity: 'users',
      requiresAuth: true, roles: [], requiresMembership: false,
      params: { path: [], query: [{ name: 'ramo', type: 'string', required: true }], headers: [], body: [] },
      responses: [{ status: 200, description: 'ok' }, { status: 401, description: 'no autenticado' }],
    },
    {
      id: 'ep_book', method: 'POST', path: '/sessions', summary: 'Agendar', entity: 'sessions',
      requiresAuth: true, roles: ['Estudiante'], requiresMembership: false,
      params: { path: [], query: [], headers: [], body: [{ name: 'tutorId', type: 'uuid', required: true }] },
      responses: [{ status: 201, description: 'creada' }, { status: 400, description: '' }, { status: 401, description: '' }, { status: 403, description: '' }],
    },
    {
      id: 'ep_get', method: 'GET', path: '/sessions/:id', summary: 'Ver sesión', entity: 'sessions',
      requiresAuth: true, roles: [], requiresMembership: true,
      params: { path: [{ name: 'id', type: 'uuid', required: true }], query: [], headers: [], body: [] },
      responses: [{ status: 200, description: '' }, { status: 401, description: '' }, { status: 403, description: '' }, { status: 404, description: '' }],
    },
  ],
};

const FRONTEND = {
  platform: 'web',
  screens: [
    {
      id: 'scr_search', name: 'Buscar', purpose: 'Buscar tutores', roles: ['Estudiante'], features: ['feat_buscar'],
      endpoints: ['GET /api/tutors'], components: [{ type: 'form', label: 'Ramo' }, { type: 'list', label: 'Tutores' }], roleVariants: [],
    },
    {
      id: 'scr_book', name: 'Agendar', purpose: 'Reservar', roles: ['Estudiante', 'Tutor'], features: ['feat_agendar'],
      endpoints: ['POST /api/sessions', 'GET /sessions/:id'], components: [{ type: 'card', label: 'Bloques' }],
      roleVariants: [{ role: 'Tutor', differences: 'Ve su agenda en vez de reservar' }],
    },
  ],
  navigation: [{ from: 'scr_search', to: 'scr_book', trigger: 'Elegir tutor' }],
};

const ARCHITECTURE_AI = {
  evaluations: [
    'MONOLITH_SSR', 'SPA_REST', 'SERVERLESS_BAAS', 'MICROSERVICES', 'MODULAR_MONOLITH_MULTICLIENT',
  ].map((id, i) => ({
    scenarioId: id,
    justification: `Evaluación del escenario ${id} para TutorMatch considerando estudiantes, tutores y agenda relacional.`,
    pros: ['a'], cons: ['b'], fitScore: i === 1 ? 5 : 3,
  })),
  recommendedId: 'SPA_REST',
  recommendationReason: 'Equipo chico, modelo relacional, solo web',
  // La IA intenta "confirmar" sola: el sistema debe ignorarlo
  selectedId: 'SPA_REST',
  confirmed: true,
  auth: { identity: 'Login local + Google', session: 'JWT corto + refresh', permissions: 'Middleware por rol', sso: 'Google OAuth' },
  capabilities: {
    files: 'No aplica: el MVP no maneja archivos subidos por usuarios.',
    backgroundJobs: 'Cola de trabajos en la BD con un worker que envía recordatorios 24 h antes de cada sesión, con 3 reintentos.',
    notifications: 'Correo transaccional con un proveedor SMTP; si falla, se reintenta y se registra en el log.',
    ai: 'No aplica: el MVP no usa IA ni otros servicios externos aparte del correo.',
    documents: 'No aplica: no se generan PDF ni enlaces compartidos en el MVP.',
    concurrency: 'Restricción única por bloque en la BD; una segunda reserva del mismo bloque responde 409.',
    dataProtection: 'HTTPS, contraseñas con bcrypt, respaldo diario de la BD y borrado de la cuenta a pedido.',
  },
  operations: {
    docker: 'Dockerfile para API', deployment: 'Azure App Service', envVars: [{ name: 'DATABASE_URL', description: 'BD' }],
    environments: ['dev', 'prod'], observability: 'Logs + App Insights',
  },
  compatibility: [],
};

module.exports = { PROBLEM, MVP, DATABASE, API, FRONTEND, ARCHITECTURE_AI };
