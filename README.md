# Ideator (el-anillo-2)

Ideator es una plataforma con IA que guía a un equipo desde una idea vaga hasta especificaciones listas para construir. Recorre 6 etapas en orden: **Problema y usuarios → MVP y requisitos → Base de datos → API → Frontend → Arquitectura**. Al final hace una revisión de consistencia y genera 2 documentos Markdown: la especificación del producto y la arquitectura.

- `backend/`: Node.js + Express + Prisma 7 + PostgreSQL (Supabase). La IA es Azure OpenAI (`gpt-4.1-mini`).
- `frontend/`: React + Vite.
- `docs/`: [DoD por tarea](docs/DoD-checklist.md), [reglas del checklist y supuestos](docs/ideator-reglas-checklist.md), [despliegue en Render](docs/DESPLIEGUE.md) y [checklist del video ExpoPRO](docs/EXPOPRO-video.md).

**En la nube:** Ideator corre como un solo servicio en Render (API + frontend compilado), con la BD en Supabase y la IA en Azure. Ver [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Levantar el proyecto (Windows / PowerShell)

### 1. Backend

```powershell
cd backend
npm install
# Copia backend\.env.example a backend\.env y completa los valores (BD, JWT, Google, Azure)
npx prisma migrate deploy   # crea las tablas nuevas en Supabase
npm run db:seed             # usuarios demo: test@example.com / password123, admin@example.com / adminpass123
npm run dev                 # http://localhost:3001
```

### 2. Frontend, en otra terminal

```powershell
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

Abre http://localhost:5173, crea una cuenta y luego un proyecto.

> Si la conexión a Supabase falla con `P1001` en el WiFi de la casa, usa el hotspot del celular (el WiFi bloquea el puerto 5432).

## Variables de entorno de la IA

En `backend/.env`:

```
AZURE_OPENAI_ENDPOINT=https://<recurso>.services.ai.azure.com/openai/v1
AZURE_OPENAI_API_KEY=<key>
AZURE_OPENAI_DEPLOYMENT=gpt-4.1-mini
```

Para comprobar que la conexión funciona: `npm run ai:check`, desde `backend`.

Para desarrollar sin gastar cuota: `AI_MOCK=1`. La IA responde texto simulado y no cambia los datos.

## Pruebas

```powershell
cd backend
npm test              # todas, contra una BD LOCAL (se bloquea si DATABASE_URL apunta a Supabase)
npm run test:unit     # solo las unitarias (no usan BD)
npm run test:report   # todas + reporte detallado en reports/test-report.json (lo genera también GitHub Actions)
```

- **Unitarias** (`*.unit.test.js`): motor del Ideator (reglas bloqueantes/abiertas, validaciones, consistencia), supuestos y documentos finales, seguridad (JWT, 401/403/404) y el servicio de IA. Piezas aisladas, sin BD ni servidor.
- **Funcionales**: casos de uso completos por la API HTTP contra la BD, con escenarios exitosos y de error (registro/login/SSO, proyectos privados e invitaciones, el flujo completo de las 6 etapas hasta los `.md`, supuestos, etc.).

En la app, la pestaña **Pruebas** de cada proyecto muestra las pruebas unitarias y funcionales **del producto que se está definiendo**. Ideator las deriva de las etapas aprobadas:
- **Unitarias:** reglas de negocio, restricciones de la BD, validaciones y permisos de la API.
- **Funcionales:** el recorrido principal, los casos borde, cada respuesta de cada endpoint y las vistas por rol.

Salen también en el Anexo F de la especificación y se pueden descargar como `.md`.

GitHub Actions (`.github/workflows/ci.yml`) corre todas las pruebas contra un Postgres temporal, sube el reporte como artefacto y compila el frontend en cada push a `main`.

## Cómo funciona el motor del Ideator

En cada etapa la IA conversa y devuelve, en JSON:

- su respuesta;
- el estado estructurado de la etapa: usuarios, funcionalidades, tablas, endpoints, pantallas, etc.;
- las preguntas que quedan pendientes.

Cuando el usuario no sabe algo o pide que se asuma, la IA lo registra como **supuesto** (con justificación e impacto). Un supuesto de impacto alto sin confirmar bloquea la etapa. Los supuestos se ven en la pestaña **Supuestos** y salen en los documentos finales.

El sistema suma sus propias **reglas** (`backend/ideator/stages/*.js`) para armar el checklist. Si hay pendientes **bloqueantes**, la etapa no se puede aprobar. Al aprobarla se guarda una **versión inmutable**, que pasa a ser el contexto de las etapas siguientes. Si el dueño **reabre** una etapa, todas las posteriores también se reabren (en cascada) y hay que volver a aprobarlas en orden. Lo definido en ellas se conserva y las versiones anteriores quedan en el historial.

| Pieza | Archivo |
|---|---|
| Etapas (esquema, reglas, validación) | `backend/ideator/stages/` |
| Prompts y checklist | `backend/ideator/engine.js` |
| Escenarios de arquitectura (los 5) | `backend/ideator/architectureScenarios.js` |
| Consistencia entre etapas | `backend/ideator/consistency.js` |
| Supuestos (todas las etapas) | `backend/ideator/assumptions.js` |
| Pruebas del producto (por proyecto) | `backend/ideator/testPlan.js`, `frontend/src/pages/ProjectTests.jsx` |
| Documentos finales | `backend/ideator/documents.js` |
| Reporte de pruebas (CI) | `backend/scripts/test-report.js` |
| Llamada a Azure OpenAI | `backend/services/ai.js` |
| Rutas | `backend/routes/{auth,projects,ideator}.js` |
