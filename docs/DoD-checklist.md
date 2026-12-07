# Ideator: cumplimiento de los DoD del backlog

Para cada tarea del backlog (10 sprints) esta tabla indica dónde está implementada y qué test lo demuestra. Los tests están en `backend/__tests__/`. Para correrlos: `cd backend && npm test`, o dejar que los corra el CI en GitHub Actions.

Estado: ✅ cumple el DoD · ⚠️ cumple con una observación.

## Sprint 1: Autenticación (parte 1)

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Modelo de datos de usuario + migraciones | ✅ | `prisma/schema.prisma` (User), `migrations/20260101…` | `project.model.test.js` (crea usuarios en la BD real) |
| Endpoint de registro `POST /auth/register` | ✅ | `routes/auth.js`. Email único y con formato válido, bcrypt, responde 201 o 409. | `auth.flows.test.js` › Registro |
| Endpoint de login `POST /auth/login` | ✅ | `routes/auth.js`, `lib/tokens.js`. JWT con expiración; credenciales inválidas → 401. | `auth.flows.test.js` › Login, `auth.middleware.test.js` |
| Middleware de autenticación JWT | ✅ | `middleware/auth.js`. Sin token → 401; con token inyecta `req.user`. | `auth.middleware.test.js` |
| Pantalla de registro | ✅ | `frontend/src/pages/Register.jsx`. Valida campos, muestra errores del backend y redirige al login. | Flujo probado en el navegador |
| Pantalla de login | ✅ | `pages/Login.jsx`. Token en cookie HttpOnly (el JS no lo ve); redirige al dashboard. | Flujo probado en el navegador |

## Sprint 2: Autenticación (parte 2)

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| SSO OAuth con Google | ✅ | `routes/auth.js` (google). Crea o vincula al usuario, maneja errores del callback y emite token propio. | `sso.google.test.js` |
| Recuperación de contraseña | ⚠️ | `POST /auth/forgot-password` y `/auth/reset-password`. Token temporal guardado como hash SHA-256, de un solo uso, expira en 30 min. | `auth.flows.test.js` › Recuperación. **Observación:** todavía no hay servicio de correo. En desarrollo el link aparece en pantalla y en la consola. |
| Refresh token / expiración de sesión | ✅ | `POST /auth/refresh`, `lib/tokens.js` (access de 15 min + refresh de 7 días). Token expirado → 401. | `auth.flows.test.js` › Refresh |
| Autorización en backend (anti-bypass) | ✅ | `middleware/authorize.js`. Rol insuficiente → 403. | `authorization.test.js` |
| Pantallas "Olvidé mi contraseña" y reset | ✅ | `pages/ForgotPassword.jsx`, `pages/ResetPassword.jsx` | Flujo probado en el navegador |
| Botón SSO en el frontend | ✅ | Botón en `Login.jsx` hacia `/api/auth/google?redirect=1`. Los errores vuelven a `/login?error=…`. | `routes/auth.js` (modo app) |

## Sprint 3: Proyectos y colaboración

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Modelo Proyecto + relación con usuarios | ✅ | `Project`, `ProjectMember` (roles y estado) | `project.model.test.js` |
| `POST /projects` | ✅ | `routes/projects.js`. Privado por defecto (`isPrivate`), el creador queda como OWNER, responde 201. | `projects.test.js` › Crear |
| `POST /projects/:id/invite` | ✅ | Valida que sea owner, asigna el rol, responde 409 si ya es miembro (también ante invitaciones simultáneas). | `projects.test.js` › Invitar |
| Middleware de autorización por proyecto | ✅ | `middleware/projectAuthorize.js`. No-miembro → 404, rol insuficiente → 403. | `projectAuthorization.test.js` (incluye bypass cambiando el id) |
| Historial de cambios / auditoría | ✅ | Tabla `activity_logs` y `GET /projects/:id/history` (user_id + timestamp) | `projects.test.js` › Historial, `ideator.flow.test.js` |
| Pantalla de listado y creación de proyectos | ✅ | `pages/Projects.jsx` | Flujo probado en el navegador |
| Pantalla de invitación de colaboradores | ✅ | `pages/Team.jsx`. Invitar por email; estado pendiente/aceptada; el formulario solo lo ve el owner. | Flujo probado en el navegador |

## Sprint 4: Definición inicial del producto (I)

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Motor conversacional: definición del problema | ✅ | `ideator/engine.js`, `stages/problem.js`, `POST /stages/:stage/messages`. Preguntas guiadas; las respuestas se guardan asociadas al proyecto. | `ideator.flow.test.js` › Etapa 1 |
| Usuarios objetivo | ✅ | `targetUsers` (varios, con características y expectativas) | `ideator.rules.unit.test.js` › Problema |
| Resultados esperados | ✅ | `outcomes` (métrica + meta), editables por owner y editor | Ídem |
| Alcance del MVP | ✅ | `stages/mvp.js`. Funcionalidades dentro/fuera del MVP; sin alcance no se puede avanzar. | `ideator.rules.unit.test.js` › MVP |
| Pantalla de flujo conversacional | ✅ | `pages/StageView.jsx`, `Chat.jsx`. Barra de progreso; se pueden editar respuestas previas. | `ideator.flow.test.js` (edición de mensajes) |
| Persistencia y edición colaborativa | ✅ | Bloqueo optimista con `version`. Sincronización cada 5 s; aviso en vez de sobrescribir. | `ideator.flow.test.js` › edición concurrente (409) |

## Sprint 5: Definición inicial del producto (II)

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Detección de preguntas bloqueantes | ✅ | Checklist por etapa. Aprobar con bloqueantes → 409 con la lista; la etapa siguiente queda bloqueada. | `ideator.flow.test.js` |
| Pantalla de checklist de la etapa | ✅ | `components/Checklist.jsx` y la pista de etapas, que marca los bloqueantes | Flujo probado en el navegador |
| Recorrido principal | ✅ | `mainFlow` vinculado a las funcionalidades del MVP; se exporta en los documentos finales | `ideator.rules.unit.test.js` › MVP |
| Diferenciación entre info. abierta y bloqueante | ✅ | `docs/ideator-reglas-checklist.md`, `engine.classifyAiItem` | `ideator.rules.unit.test.js` › Clasificación |
| Requisitos funcionales, reglas de negocio e integraciones | ✅ | `requirements.functional / businessRules / integrations` | Ídem |
| Detección de casos borde | ✅ | Las 6 categorías del enunciado (falta de información, datos inválidos, acción imposible, permisos, recurso inexistente, dependencia caída) son obligatorias y quedan registradas como requisitos | `ideator.rules.unit.test.js` › casos borde |

## Sprint 6: Base de datos

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Generación del modelo físico | ✅ | `POST /stages/DATABASE/generate`, a partir del problema y el MVP aprobados | `ideator.flow.test.js` |
| Aprobación formal del modelo | ✅ | Solo el owner aprueba. Versión inmutable en `stage_versions` que usan las etapas siguientes. Las versiones anteriores siguen accesibles. | `ideator.flow.test.js` (inmutable, reabrir, `/versions/1`) |
| Diagrama ER | ✅ | Mermaid generado desde los datos, con zoom y navegación por entidad; se redibuja al editar | `ideator.rules.unit.test.js` › diagrama |
| Restricciones (PK, FK, índices, unicidad, obligatoriedad) | ✅ | `stages/database.js` › `validate`. Se valida antes de guardar (422). | `ideator.rules.unit.test.js` › BD, `ideator.flow.test.js` (422) |
| Edición colaborativa del modelo | ✅ | Mismo bloqueo optimista y validación después de cada edición | `ideator.flow.test.js` |
| Pantalla de edición del modelo | ✅ | `stages/DatabaseEditor.jsx` | Flujo probado en el navegador |

## Sprint 7: Backend y API

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Generación automática de endpoints | ✅ | `stages/api.js`. Se genera desde el modelo aprobado; un endpoint sobre una entidad inexistente es bloqueante. | `ideator.flow.test.js` (la IA recibe el modelo) |
| Autenticación vs. autorización (401/403) | ✅ | Reglas: requiere sesión → 401; rol o membresía → 403 | `ideator.rules.unit.test.js` › API |
| Parámetros de entrada | ✅ | path, query, headers y body con validaciones; los parámetros de ruta deben estar documentados | Ídem |
| Validación de membresía en endpoints | ✅ | Un recurso por `:id` exige `requiresMembership` o una regla de autorización | Ídem |
| Respuestas y códigos de estado | ✅ | Códigos soportados: 200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502 y 503 | Ídem |
| Pantalla de documentación de la API | ✅ | `stages/ApiViewer.jsx`. Solo lectura, navegable por endpoint; se puede copiar como Markdown y exportar a JSON. | Flujo probado en el navegador |

## Sprint 8: Frontend

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Identificación de pantallas | ✅ | `stages/frontend.js`. Coherente con los endpoints y con el MVP. | `ideator.rules.unit.test.js` › Frontend |
| Vistas diferenciadas por rol | ✅ | `roles` y `roleVariants`; obligatorio si hay 2 o más tipos de usuario | Ídem |
| Mockups de baja fidelidad | ✅ | `components` por pantalla, dibujados como wireframe | Ídem (pantalla sin mockup → bloqueante) |
| Coherencia entre frontend y alcance | ✅ | Pantallas fuera del MVP y funcionalidades sin pantalla quedan señaladas | Ídem |
| Mapa de navegación | ✅ | Mermaid flowchart con nodos clicables | Ídem |
| Pantalla de mapa y mockups | ✅ | `stages/FrontendViewer.jsx` | Flujo probado en el navegador |

## Sprint 9: Arquitectura

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Selección entre 5 escenarios | ⚠️ | `ideator/architectureScenarios.js`. La IA justifica cada escenario según el producto y recomienda uno. | `ideator.flow.test.js`. **Observación:** los 4 escenarios base son supuestos. Si el enunciado del curso define otros, hay que cambiarlos en ese archivo. |
| Autenticación, SSO y autorización en la arquitectura | ✅ | `auth.identity / session / permissions / sso` son obligatorios | `ideator.rules.unit.test.js` › Arquitectura |
| Quinto escenario | ✅ | `MODULAR_MONOLITH_MULTICLIENT`, con BD, backend, frontend y justificación (`whenToUse`) | Archivo de escenarios |
| Pantalla de comparación y selección | ✅ | `stages/ArchitectureView.jsx`. Elegir y luego confirmar; la IA no puede confirmar por el usuario. | `ideator.flow.test.js` |
| Aspectos operacionales | ✅ | Docker, despliegue, variables de entorno, ambientes y observabilidad son obligatorios | `ideator.rules.unit.test.js` |
| Coherencia con decisiones previas | ✅ | `checkCompatibility`: BD documental vs. modelo relacional, API, plataforma del frontend | `ideator.rules.unit.test.js`, `ideator.flow.test.js` |

## Sprint 10: Consistencia, documentación, testing y cierre

| Tarea | Estado | Dónde | Evidencia |
|---|---|---|---|
| Validación de consistencia entre etapas | ✅ | `ideator/consistency.js` (reglas) + revisión con IA. Una contradicción bloquea el cierre. | `ideator.rules.unit.test.js` › Consistencia, `ideator.flow.test.js` |
| Suite end-to-end | ✅ | `ideator.flow.test.js`: crear proyecto → 6 etapas → consistencia → documentos, con casos de error. Corre en CI. | `.github/workflows/ci.yml` |
| Checklist consolidado previo | ✅ | `GET /projects/:id/review`, `pages/Review.jsx`. Bloquea si hay pendientes o inconsistencias. | `ideator.flow.test.js` › Cierre |
| Markdown de arquitectura | ✅ | `ideator/documents.js` (ARCHITECTURE) + anexos de stack, variables y DDL | `ideator.flow.test.js` (descarga) |
| Markdown de especificación | ✅ | `documents.js` (SPECIFICATION) + anexos SQL, ER, endpoints y pantallas | Ídem |
| Tests unitarios de lógica crítica | ✅ | Permisos, reglas, consistencia, documentos e IA | `ideator.rules.unit.test.js`, `ai.service.unit.test.js` |
| Hardening y caso simulado | ⚠️ | Hecho: manejo central de errores, timeouts de la IA, límites de tamaño y bloqueo optimista. | **Pendiente del equipo:** probar contra el caso simulado de evaluación cuando lo entreguen. |

## Mejoras finales (ExpoPRO, diciembre)

| Mejora | Estado | Dónde | Evidencia |
|---|---|---|---|
| Supuestos explícitos en las 6 etapas | ✅ | `ideator/assumptions.js`, pestaña **Supuestos** (`components/Assumptions.jsx`). Un supuesto de impacto alto sin confirmar es bloqueante. | `ideator.assumptions-docs.unit.test.js`, `ideator.assumptions.flow.test.js` |
| 6 categorías de casos borde del enunciado | ✅ | `stages/mvp.js` (se agregan datos inválidos y acción que no se puede completar) | `ideator.rules.unit.test.js` |
| Pruebas unitarias y funcionales de cada proyecto | ✅ | `ideator/testPlan.js` + pestaña **Pruebas** del proyecto (`pages/ProjectTests.jsx`, `GET /projects/:id/tests`). Unitarias: reglas de negocio, restricciones de BD, validaciones y permisos de la API. Funcionales: recorrido principal, casos borde, cada respuesta de cada endpoint y vistas por rol. | `ideator.testPlan.unit.test.js`, `ideator.flow.test.js` |
| Documentos listos para una IA externa | ✅ | `documents.js`: instrucciones para quien implementa, Anexo E (supuestos) y Anexo F (pruebas unitarias y funcionales del producto) | `ideator.assumptions-docs.unit.test.js` |
| Pruebas unitarias de seguridad | ✅ | JWT, `authenticate`, `requireRole`, `requireProjectRole` aislados | `security.unit.test.js` |
| Reabrir en cascada | ✅ | Reabrir una etapa reabre todas las posteriores aprobadas; se vuelven a aprobar en orden. Datos e historial de versiones se conservan. | `ideator.flow.test.js` |
| Despliegue en la nube | ✅ | `render.yaml` (un servicio: API + frontend), health check con BD, `trust proxy`, `Cache-Control: no-store` | `server.test.js`, [DESPLIEGUE.md](DESPLIEGUE.md) |
