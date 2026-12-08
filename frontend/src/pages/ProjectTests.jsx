import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { download, get } from '../api';

const SOURCES = {
  MVP: 'reglas de negocio, recorrido principal y casos borde',
  DATABASE: 'restricciones del modelo de datos',
  API: 'validaciones, permisos y respuestas de cada endpoint',
  FRONTEND: 'diferencias de cada pantalla según el rol',
};

/**
 * Pruebas unitarias y funcionales del PRODUCTO que define este proyecto.
 * Las deriva Ideator de las etapas aprobadas (crece a medida que se
 * aprueban) y salen en el Anexo I de la especificación.
 */
export default function ProjectTests({ project }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('unit');

  useEffect(() => {
    get(`/projects/${project.id}/tests`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [project.id]);

  const groups = useMemo(() => {
    if (!data) return [];
    const list = data.plan[kind];
    const byArea = new Map();
    list.forEach((t) => {
      if (!byArea.has(t.area)) byArea.set(t.area, []);
      byArea.get(t.area).push(t);
    });
    return [...byArea.entries()];
  }, [data, kind]);

  if (error) return <p className="notice error">{error}</p>;
  if (!data) return <p className="muted">Cargando pruebas…</p>;

  const { unit, functional } = data.plan;
  const stage = (k) => data.stages.find((s) => s.key === k);
  const total = unit.length + functional.length;

  return (
    <section className="ptests">
      <header className="stage-head">
        <div>
          <h2>Pruebas del producto</h2>
          <p className="muted">
            Las pruebas <strong>unitarias</strong> y <strong>funcionales</strong> que deberá tener <strong>{project.name}</strong>. Ideator las
            arma con las decisiones aprobadas de cada etapa, así que la lista crece a medida que aprueban. Van en el{' '}
            <strong>Anexo I</strong> de la especificación para que quien implemente el producto las automatice.
          </p>
        </div>
        <div className="stage-actions">
          <button className="btn" onClick={() => download(`/projects/${project.id}/tests?format=md`, 'pruebas.md')} disabled={!total}>
            Descargar .md
          </button>
        </div>
      </header>

      <div className="ptests-sources">
        {Object.entries(SOURCES).map(([k, what]) => {
          const s = stage(k);
          return (
            <Link key={k} to={`../stage/${k}`} relative="path" className={`source ${s?.approved ? 'on' : ''}`}>
              <span className="mark-sm" aria-hidden="true">{s?.approved ? '✓' : '·'}</span>
              <span>
                <strong>{s?.title || k}</strong>
                <span className="small muted"> {s?.approved ? '' : '(sin aprobar) '}→ {what}</span>
              </span>
            </Link>
          );
        })}
      </div>

      {!total ? (
        <div className="empty-tests">
          <p><strong>Todavía no hay pruebas.</strong></p>
          <p className="muted small">Aprueba la etapa <strong>MVP y requisitos</strong> para ver las primeras: una por cada regla de negocio, el recorrido principal y cada caso borde.</p>
        </div>
      ) : (
        <>
          <div className="side-tabs ptests-tabs" role="tablist">
            <button role="tab" aria-selected={kind === 'unit'} className={kind === 'unit' ? 'active' : ''} onClick={() => setKind('unit')}>
              Unitarias <span className="count">{unit.length}</span>
            </button>
            <button role="tab" aria-selected={kind === 'functional'} className={kind === 'functional' ? 'active' : ''} onClick={() => setKind('functional')}>
              Funcionales <span className="count">{functional.length}</span>
            </button>
          </div>
          <p className="small muted ptests-help">
            {kind === 'unit'
              ? 'Verifican una pieza aislada de la lógica (una regla, una restricción, un validador, una política de permisos), sin interfaz ni red.'
              : 'Recorren un caso de uso completo como lo vive el usuario: el recorrido principal, los casos borde y cada respuesta de la API, incluidos los errores.'}
          </p>
          {!groups.length && <p className="muted">No hay pruebas de este tipo todavía: aprueba más etapas.</p>}
          {groups.map(([area, tests]) => (
            <section key={area} className="test-group">
              <h3 className="h3">{area} <span className="count">({tests.length})</span></h3>
              <div className="table-wrap">
                <table className="test-table">
                  <thead>
                    <tr><th>ID</th><th>Escenario</th><th>Resultado esperado</th></tr>
                  </thead>
                  <tbody>
                    {tests.map((t) => (
                      <tr key={t.id}>
                        <td><code>{t.id}</code></td>
                        <td>{t.scenario}</td>
                        <td>{t.expected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
    </section>
  );
}
