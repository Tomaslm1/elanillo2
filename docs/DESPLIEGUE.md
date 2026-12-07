# Despliegue en Render (Ideator en la nube)

Ideator queda publicado como **un solo servicio web en Render**: el mismo servidor Express entrega la API (`/api/...`) y el frontend compilado. La base de datos sigue en **Supabase** y la IA en **Azure OpenAI**, así que en el computador no queda corriendo nada.

```
Navegador ──HTTPS──► Render (Express: /api + frontend React compilado)
                         ├──► Supabase (PostgreSQL)
                         └──► Azure OpenAI (gpt-4.1-mini)
```

**Por qué un solo servicio y no Vercel + Render:** el proxy de Vercel cancela la solicitud si el backend tarda más de 120 s en empezar a responder, y generar los dos documentos finales puede tardar más que eso. Con un solo servicio tampoco hay CORS ni cookies entre dominios.

## Antes de empezar

- Haz commit y push a `main` de todo (con GitHub Desktop). Render despliega desde GitHub.
- Ten a mano los valores de tu `backend\.env`: `DATABASE_URL`, `DIRECT_DATABASE_URL` y las tres `AZURE_OPENAI_*`.
- Las tablas ya existen en Supabase, así que el despliegue no corre migraciones.

## Paso a paso

1. Entra a <https://render.com> y crea una cuenta con **"Sign in with GitHub"**.
2. Ve a **New → Blueprint** y elige el repositorio `el-anillo-2`. Render lee el archivo `render.yaml` de la raíz y propone el servicio **ideator**.
3. Te va a pedir los valores marcados como secretos. Cópialos desde tu `backend\.env`:

   | Variable | Valor |
   |---|---|
   | `DATABASE_URL` | el mismo de tu `.env` (pooler de Supabase, puerto 6543) |
   | `DIRECT_DATABASE_URL` | el mismo de tu `.env` |
   | `AZURE_OPENAI_ENDPOINT` | `https://ideator-resource.services.ai.azure.com/openai/v1` |
   | `AZURE_OPENAI_API_KEY` | la key de tu `.env` |
   | `AZURE_OPENAI_DEPLOYMENT` | `gpt-4.1-mini` |
   | `FRONTEND_URL` | por ahora déjalo vacío; lo completas en el paso 5 |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | los de tu `.env` (si no usan Google, déjalos vacíos) |
   | `GOOGLE_CALLBACK_URL` | lo completas en el paso 5 |

   `JWT_SECRET` y `JWT_REFRESH_SECRET` los genera Render solo.
4. Haz clic en **Apply**. El primer build tarda unos 3 a 5 minutos. Cuando termine, arriba aparece la URL, algo como `https://ideator-xxxx.onrender.com`.
5. En **Environment**, completa estas variables con esa URL y guarda (Render vuelve a desplegar):
   - `FRONTEND_URL` = `https://ideator-xxxx.onrender.com`
   - `GOOGLE_CALLBACK_URL` = `https://ideator-xxxx.onrender.com/api/auth/google/callback`
6. **Solo si usan login con Google:** en Google Cloud Console → APIs y servicios → Credenciales → tu cliente OAuth, agrega en **URIs de redireccionamiento autorizados** la misma `GOOGLE_CALLBACK_URL`, y en **Orígenes autorizados de JavaScript** la URL base.
7. Prueba:
   - `https://ideator-xxxx.onrender.com/api/health` debe responder `{"ok":true,"db":"ok","ai":"configured",...}`.
   - Abre la URL base, crea una cuenta, crea un proyecto y manda un mensaje en la etapa 1.
   - Dentro del proyecto, abre la pestaña **Pruebas**.

## Cosas a saber

- **El plan gratis se duerme** después de 15 minutos sin uso, y la primera visita tarda cerca de un minuto en despertarlo. **Antes de grabar el video, abre la URL y espera a que cargue.**
- **Supabase gratis se pausa** después de una semana sin uso. Si `/api/health` dice `"db":"error"`, entra a Supabase y presiona **Restore**.
- **Si cambias la key de Azure**, actualízala en Render → Environment (el `.env` de tu PC no se sube).
- **Recuperar contraseña:** en producción no se muestra el link en pantalla (no hay servicio de correo). Para la demo usen login normal o Google.
- **Cada push a `main` vuelve a desplegar** automáticamente.

## Pruebas automatizadas de Ideator

Las pruebas **no se corren contra Supabase** (crean y borran datos); hay un bloqueo que lo impide. Corren solas en **GitHub Actions** en cada push a `main`, contra un Postgres temporal. Para ver el resultado: GitHub → pestaña **Actions** → la última ejecución. Ahí también se puede descargar el reporte detallado (`test-report`, en **Artifacts**).
