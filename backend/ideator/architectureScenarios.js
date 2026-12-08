/**
 * Catálogo de los 5 escenarios de arquitectura (EPIC 7, Sprint 9).
 *
 * Los escenarios 1-4 son los escenarios base; el 5 es el escenario NUEVO
 * definido por el equipo. Si el enunciado del curso define otros escenarios
 * base, basta con cambiarlos acá: la IA, las validaciones y el frontend
 * leen este archivo.
 *
 * Campos usados por la validación de coherencia:
 *  - dbKind: 'relational' | 'document'  → se compara con el modelo de datos
 *  - apiStyle: 'REST' | 'GraphQL'      → se compara con la etapa API
 *  - clients: plataformas que soporta  → se compara con la etapa Frontend
 */
const SCENARIOS = [
  {
    id: 'MONOLITH_SSR',
    name: 'Monolito web con renderizado en servidor',
    summary: 'Una sola aplicación que sirve HTML renderizado en el servidor y accede directo a la base de datos.',
    database: 'PostgreSQL',
    backend: 'Node.js + Express con vistas en servidor (o Django / Rails)',
    frontend: 'HTML renderizado en servidor + algo de JavaScript',
    communication: 'Formularios HTTP y rutas del mismo servidor; sin API pública separada',
    dbKind: 'relational',
    apiStyle: 'REST',
    clients: ['web'],
    isNew: false,
  },
  {
    id: 'SPA_REST',
    name: 'SPA + API REST + base relacional',
    summary: 'Frontend de una sola página que consume una API REST stateless; base de datos relacional.',
    database: 'PostgreSQL (gestionado, ej: Supabase o Azure Database for PostgreSQL)',
    backend: 'Node.js + Express + Prisma (API REST)',
    frontend: 'React + Vite (SPA)',
    communication: 'HTTPS/JSON entre SPA y API; sesión con JWT en cookie HttpOnly',
    dbKind: 'relational',
    apiStyle: 'REST',
    clients: ['web'],
    isNew: false,
  },
  {
    id: 'SERVERLESS_BAAS',
    name: 'Serverless + Backend as a Service (documental)',
    summary: 'Sin servidor propio: base de datos documental, auth y funciones del proveedor.',
    database: 'Firestore (documental, NoSQL)',
    backend: 'Firebase Auth + Cloud Functions',
    frontend: 'React (web) o React Native / Expo (móvil) usando el SDK del proveedor',
    communication: 'SDK del proveedor en tiempo real + funciones HTTP para lógica sensible',
    dbKind: 'document',
    apiStyle: 'REST',
    clients: ['web', 'mobile'],
    isNew: false,
  },
  {
    id: 'MICROSERVICES',
    name: 'Microservicios en contenedores',
    summary: 'Servicios independientes por dominio detrás de un API Gateway, cada uno con su base.',
    database: 'PostgreSQL por servicio + Redis para caché/colas',
    backend: 'Servicios Node.js en Docker, orquestados con Kubernetes (AKS) + API Gateway',
    frontend: 'React (web) y/o app móvil',
    communication: 'REST entre gateway y servicios; eventos asíncronos por cola (ej: RabbitMQ)',
    dbKind: 'relational',
    apiStyle: 'REST',
    clients: ['web', 'mobile'],
    isNew: false,
  },
  {
    id: 'MODULAR_MONOLITH_MULTICLIENT',
    name: 'Monolito modular multicliente con IA gestionada (escenario nuevo)',
    // Nombre para los documentos: el patrón sin el proveedor de IA, que el equipo puede cambiar (p. ej. un modelo local)
    docName: 'Monolito modular multicliente',
    summary:
      'Un solo backend desplegable dividido en módulos por dominio, que atiende a web y móvil con la misma API y delega la IA a un servicio gestionado.',
    database: 'PostgreSQL (un esquema por módulo) + almacenamiento de objetos para archivos',
    backend: 'Node.js + Express/NestJS modular en un contenedor Docker (Azure App Service / Container Apps)',
    frontend: 'React + Vite (web) y React Native / Expo (móvil) compartiendo el cliente de la API',
    communication: 'Una sola API REST para ambos clientes; servicios externos (por ejemplo, IA gestionada) vía HTTPS',
    dbKind: 'relational',
    apiStyle: 'REST',
    clients: ['web', 'mobile'],
    isNew: true,
    whenToUse:
      'Equipos chicos que necesitan web y móvil desde el MVP: evita la complejidad operativa de microservicios pero mantiene fronteras claras por módulo, para poder separar un servicio más adelante si crece.',
  },
];

module.exports = { SCENARIOS };
