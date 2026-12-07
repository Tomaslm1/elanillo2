/**
 * Corre TODAS las pruebas (unitarias y funcionales) y guarda un reporte
 * legible en backend/reports/test-report.json (unitarias vs funcionales,
 * qué cubre cada archivo y el resultado de cada prueba). GitHub Actions lo
 * genera en cada push y lo deja como artefacto descargable.
 *
 *   npm run test:report
 *
 * Usa la BD de DATABASE_URL, que debe ser LOCAL (nunca Supabase: hay un
 * bloqueo en __tests__/helpers/globalSetup.js), y la IA va simulada.
 */
const { spawnSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'reports');
const RAW = path.join(OUT_DIR, '.jest-raw.json');
const OUT = path.join(OUT_DIR, 'test-report.json');

/**
 * Qué cubre cada archivo. UNITARIA = una pieza aislada (sin BD ni servidor,
 * dependencias simuladas). FUNCIONAL = un caso de uso completo por la API
 * HTTP, contra la base de datos, como lo vería un usuario.
 */
const SUITES = {
  'ideator.rules.unit.test.js': ['unit', 'Motor del Ideator: reglas bloqueantes vs abiertas de las 6 etapas, validaciones de BD/API/frontend, consistencia entre etapas y diagramas'],
  'ideator.assumptions-docs.unit.test.js': ['unit', 'Supuestos (impacto alto bloquea) y partes fijas de los documentos finales: instrucciones para la IA, supuestos y casos de prueba'],
  'ideator.testPlan.unit.test.js': ['unit', 'Pruebas que Ideator genera para cada proyecto: unitarias (reglas, BD, validaciones, permisos) y funcionales (recorrido, casos borde, API, roles)'],
  'security.unit.test.js': ['unit', 'Seguridad: tokens JWT, autenticación (401) y autorización por rol y por proyecto (403/404)'],
  'ai.service.unit.test.js': ['unit', 'Servicio de IA (Azure OpenAI): configuración, errores, límites y reintentos'],
  'ideator.flow.test.js': ['functional', 'Flujo completo del Ideator: conversar, generar, editar, aprobar las 6 etapas, validar consistencia, ver las pruebas del proyecto y generar los .md'],
  'ideator.assumptions.flow.test.js': ['functional', 'Supuestos desde la perspectiva del equipo: registrar, bloquear la aprobación y confirmar'],
  'auth.flows.test.js': ['functional', 'Registro, login, refresh de sesión y recuperación de contraseña'],
  'sso.google.test.js': ['functional', 'Single Sign-On con Google (OAuth) y protección CSRF'],
  'auth.middleware.test.js': ['functional', 'Acceso a /api/me con y sin sesión'],
  'authorization.test.js': ['functional', 'Autorización por rol (401 vs 403) y anti-bypass'],
  'projects.test.js': ['functional', 'Proyectos privados, invitaciones, roles e historial'],
  'projectAuthorization.test.js': ['functional', 'Privacidad de proyectos: no se accede cambiando el id en la URL'],
  'project.model.test.js': ['functional', 'Modelo de datos de proyectos y miembros contra la BD real'],
  'server.test.js': ['functional', 'Preparación para la nube: health check con BD, API sin caché y 404 en JSON'],
};

function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch (_) {
    return null;
  }
}

function build(raw) {
  const suites = raw.testResults
    .map((r) => {
      const file = path.basename(r.name);
      const [kind, description] = SUITES[file] || [/unit/.test(file) ? 'unit' : 'functional', ''];
      const tests = r.assertionResults.map((t) => ({
        title: t.title,
        group: t.ancestorTitles.join(' › '),
        status: t.status, // passed | failed | pending
        durationMs: t.duration ?? null,
        ...(t.status === 'failed' ? { error: (t.failureMessages || []).join('\n').split('\n').slice(0, 6).join('\n') } : {}),
      }));
      return {
        file,
        kind,
        description,
        status: r.status === 'passed' ? 'passed' : 'failed',
        durationMs: r.endTime && r.startTime ? r.endTime - r.startTime : null,
        ...(r.status !== 'passed' && !tests.length ? { error: String(r.message || '').slice(0, 800) } : {}),
        tests,
      };
    })
    .sort((a, b) => (a.kind === b.kind ? a.file.localeCompare(b.file) : a.kind === 'unit' ? -1 : 1));

  const count = (kind) => {
    const list = suites.filter((s) => !kind || s.kind === kind).flatMap((s) => s.tests);
    return {
      suites: suites.filter((s) => !kind || s.kind === kind).length,
      total: list.length,
      passed: list.filter((t) => t.status === 'passed').length,
      failed: list.filter((t) => t.status === 'failed').length,
    };
  };

  return {
    generatedAt: new Date().toISOString(),
    command: 'cd backend && npm run test:report',
    commit: git('rev-parse --short HEAD'),
    branch: git('rev-parse --abbrev-ref HEAD'),
    node: process.version,
    success: Boolean(raw.success),
    totals: count(),
    unit: count('unit'),
    functional: count('functional'),
    suites,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const jestBin = require.resolve('jest/bin/jest');
const run = spawnSync(process.execPath, [jestBin, '--runInBand', '--json', `--outputFile=${RAW}`, ...process.argv.slice(2)], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'test' },
});

if (!fs.existsSync(RAW)) {
  console.error('No se pudo generar el reporte de Jest');
  process.exit(run.status || 1);
}
const report = build(JSON.parse(fs.readFileSync(RAW, 'utf8')));
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
fs.unlinkSync(RAW);
console.log(
  `\nReporte guardado en reports/test-report.json — ${report.totals.passed}/${report.totals.total} pruebas OK ` +
    `(unitarias ${report.unit.passed}/${report.unit.total}, funcionales ${report.functional.passed}/${report.functional.total})`
);
process.exit(run.status ?? 1);
