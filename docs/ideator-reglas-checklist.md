# Reglas del checklist: información abierta vs. bloqueante

Este documento corresponde a la tarea del Sprint 5 *"Lógica de diferenciación entre info. abierta e info. bloqueante"*. Las reglas están implementadas en `backend/ideator/engine.js` y `backend/ideator/stages/*.js`, y se prueban en `backend/__tests__/ideator.rules.unit.test.js`.

## Definiciones

- **Bloqueante:** una decisión crítica sin la cual la etapa siguiente no se puede definir de forma coherente. Mientras quede una pendiente, la etapa **no se puede aprobar** (`POST /stages/:stage/approve` responde `409 BLOCKING_PENDING` con la lista), y la etapa siguiente queda bloqueada (`409 STAGE_LOCKED`).
- **Abierta:** información que conviene completar, pero que se puede refinar después sin invalidar lo ya definido. Se muestra en el checklist y no impide avanzar.

## De dónde salen los ítems

| Origen | Cómo se calcula | ¿Se puede marcar a mano? |
|---|---|---|
| **Regla del sistema** (`source: rule`) | Se recalcula siempre desde los datos de la etapa y desde las etapas anteriores aprobadas. | No. Se resuelve completando o corrigiendo los datos. |
| **IA** (`source: ai`) | La IA los propone en cada respuesta, según lo conversado. | Sí. Un owner o editor puede marcarlo resuelto, y queda registrado en el historial. |

## Regla de clasificación para los ítems de la IA

1. Es **bloqueante** solo si la IA lo declara explícitamente como `"blocking"`.
2. Cualquier otro valor, o ninguno, se trata como **abierto**. Ante la duda, no se bloquea.
3. Si un colaborador lo marcó resuelto a mano, se mantiene resuelto aunque la IA lo vuelva a mandar pendiente.
4. Se guardan como máximo 12 ítems de la IA por etapa.

## Reglas del sistema por etapa

| Etapa | Bloqueantes | Abiertas |
|---|---|---|
| Problema | Falta el problema o la necesidad. No hay ningún usuario objetivo. Un usuario sin características o sin expectativas. No hay resultados esperados. | Falta el contexto. Un resultado sin meta medible. |
| MVP | No hay ninguna funcionalidad dentro del MVP. No hay recorrido principal. Un paso usa una funcionalidad que está fuera del MVP. No hay requisitos funcionales. Falta cubrir alguna de las 6 categorías de casos borde: falta de información, datos inválidos, acción que no se puede completar, permisos insuficientes, recurso inexistente, dependencia caída. | No hay nada fuera del MVP. Un paso sin funcionalidad vinculada. Una funcionalidad sin requisitos. No hay reglas de negocio. Un caso borde sin comportamiento esperado. |
| Base de datos | Cualquier error de validación: tabla sin PK, FK hacia una tabla o columna inexistente, tipos que no coinciden, índice sobre una columna inexistente, tablas o columnas repetidas, PK opcional, SET NULL en una columna obligatoria. No hay entidades. | No hay tabla de usuarios aunque haya usuarios objetivo. Hay varios tipos de usuario y no se guardan roles. FK sin índice. |
| API | Método inválido o duplicado. Endpoint sobre una entidad que no está en el modelo aprobado. Falta una respuesta 2xx. Requiere sesión y no documenta 401. Exige rol o membresía y no documenta 403. Accede a un recurso por `:id` sin exigir membresía ni explicar cómo valida la propiedad. Parámetro de ruta sin documentar. POST/PUT/PATCH sin body o sin 400/422. | Recurso por `:id` sin 404. POST sin 201. Tabla sin endpoints. |
| Frontend | Pantalla sin mockup. Pantalla que usa un endpoint que no está en la API aprobada. Pantalla con una funcionalidad fuera del MVP o inexistente. Funcionalidad del MVP sin pantalla. Hay 2 o más tipos de usuario y no hay vistas diferenciadas por rol. Navegación hacia pantallas que no existen. No hay mapa de navegación. | Pantalla a la que no se puede llegar. |
| Arquitectura | No se evaluó alguno de los 5 escenarios. Justificación insuficiente (menos de 40 caracteres). No hay escenario recomendado. El usuario no ha seleccionado ni confirmado un escenario. Falta identidad, sesión, permisos o SSO. Falta Docker, despliegue, variables de entorno, ambientes u observabilidad. Incompatibilidad de nivel error con lo aprobado. | Incompatibilidades de nivel warning. |

| Todas las etapas | Un **supuesto de impacto alto** que nadie del equipo ha confirmado. | Supuestos de impacto bajo o medio (quedan documentados en los `.md`). |

## Supuestos

Cuando el usuario no sabe algo, o le pide a Ideator que asuma, la decisión no se toma en silencio: queda en la lista de **Supuestos** de la etapa, con su justificación, su impacto (bajo, medio o alto) y quién lo propuso. Los supuestos de impacto **alto** cambian de forma significativa la BD, la API, la interfaz o la arquitectura, así que bloquean la etapa hasta que alguien del equipo los confirma o corrige. Todos los supuestos aparecen en una tabla en ambos documentos finales, para que la IA que implementa sepa qué se decidió así y por qué.

## Reabrir una etapa

Solo el dueño del proyecto puede reabrir una etapa aprobada. Como las etapas siguientes se construyeron sobre esa versión, **también se reabren automáticamente** (vuelven a borrador) y quedan bloqueadas hasta que se vuelva a aprobar la etapa reabierta. Después se aprueban otra vez en orden. Lo que cada etapa tenía definido se conserva, su checklist se recalcula contra las nuevas versiones previas, y todas las versiones aprobadas anteriores quedan disponibles en **Versiones**. Las etapas anteriores a la reabierta no se tocan.

## Cierre del proyecto (Sprint 10)

Los documentos finales solo se generan si se cumple todo esto:

- Todas las etapas están aprobadas y ninguna quedó desactualizada.
- No queda ningún bloqueante pendiente.
- Las reglas, vueltas a correr con las versiones aprobadas vigentes, no dan errores.
- Existe una validación de consistencia con IA hecha sobre esas mismas versiones, y no tiene contradicciones de nivel error.
