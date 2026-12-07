import { useEffect, useState } from 'react';
import { get } from '../api';

/**
 * Comparación y selección de arquitectura (Sprint 9): los 5 escenarios con
 * su justificación; el usuario elige y confirma.
 */
const CAPABILITIES = {
  files: 'Archivos',
  backgroundJobs: 'Tareas de fondo',
  notifications: 'Notificaciones',
  ai: 'IA y servicios externos',
  documents: 'Documentos y enlaces',
  concurrency: 'Concurrencia y versiones',
  dataProtection: 'Protección de datos',
};

export default function ArchitectureView({ data, view, onSelect, canSelect }) {
  const [scenarios, setScenarios] = useState(view?.scenarios?.length ? view.scenarios : []);
  useEffect(() => {
    if (!scenarios.length) get('/ideator/stages').then((r) => setScenarios(r.scenarios)).catch(() => null);
  }, [scenarios.length]);

  const evalOf = (id) => (data.evaluations || []).find((e) => e.scenarioId === id);
  const sorted = [...scenarios].sort((a, b) => (evalOf(b.id)?.fitScore || 0) - (evalOf(a.id)?.fitScore || 0));

  if (!data.evaluations?.length) {
    return <p className="empty">Usa "Generar propuesta" para que Ideator evalúe los 5 escenarios contra lo que ya está aprobado.</p>;
  }

  return (
    <div className="stack">
      {data.recommendedId && (
        <p className="notice">
          <strong>Recomendación:</strong> {scenarios.find((s) => s.id === data.recommendedId)?.name}. {data.recommendationReason}
        </p>
      )}
      <div className="scenarios">
        {sorted.map((s) => {
          const ev = evalOf(s.id);
          const selected = data.selectedId === s.id;
          return (
            <article key={s.id} className={`scenario ${selected ? 'selected' : ''} ${data.recommendedId === s.id ? 'recommended' : ''}`}>
              <header>
                <h4>{s.name}</h4>
                {ev && <span className="fit" aria-label={`Ajuste ${ev.fitScore} de 5`}>{'●'.repeat(ev.fitScore)}{'○'.repeat(5 - ev.fitScore)}</span>}
              </header>
              {s.isNew && <p className="small tag">Escenario nuevo</p>}
              <dl className="stack-dl">
                <dt>BD</dt><dd>{s.database}</dd>
                <dt>Backend</dt><dd>{s.backend}</dd>
                <dt>Frontend</dt><dd>{s.frontend}</dd>
              </dl>
              {ev ? (
                <>
                  <p className="small">{ev.justification}</p>
                  <div className="grid-2 small">
                    <ul className="pros">{ev.pros.map((p) => <li key={p}>{p}</li>)}</ul>
                    <ul className="cons">{ev.cons.map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                </>
              ) : (
                <p className="small muted">Sin evaluar.</p>
              )}
              {canSelect && (
                selected && data.confirmed ? (
                  <p className="small ok-text">Seleccionada y confirmada</p>
                ) : selected ? (
                  <button className="btn small primary" onClick={() => onSelect(s.id, true)}>Confirmar esta arquitectura</button>
                ) : (
                  <button className="btn small" onClick={() => onSelect(s.id, false)}>Elegir</button>
                )
              )}
              {!canSelect && selected && <p className="small ok-text">{data.confirmed ? 'Seleccionada y confirmada' : 'Seleccionada'}</p>}
            </article>
          );
        })}
      </div>

      <section>
        <h4>Autenticación y autorización</h4>
        <dl className="stack-dl">
          <dt>Identidad</dt><dd>{data.auth?.identity || '—'}</dd>
          <dt>Sesión / token</dt><dd>{data.auth?.session || '—'}</dd>
          <dt>Permisos</dt><dd>{data.auth?.permissions || '—'}</dd>
          <dt>SSO</dt><dd>{data.auth?.sso || '—'}</dd>
        </dl>
      </section>
      <section>
        <h4>Capacidades del sistema</h4>
        <dl className="stack-dl">
          {Object.entries(CAPABILITIES).map(([k, label]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{label}</dt>
              <dd>{data.capabilities?.[k] || <span className="err-text">Sin definir</span>}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h4>Operación</h4>
        <dl className="stack-dl">
          <dt>Docker</dt><dd>{data.operations?.docker || '—'}</dd>
          <dt>Despliegue</dt><dd>{data.operations?.deployment || '—'}</dd>
          <dt>Ambientes</dt><dd>{data.operations?.environments?.join(', ') || '—'}</dd>
          <dt>Observabilidad</dt><dd>{data.operations?.observability || '—'}</dd>
        </dl>
        {data.operations?.envVars?.length > 0 && (
          <table className="table">
            <thead><tr><th>Variable de entorno</th><th>Para qué</th></tr></thead>
            <tbody>{data.operations.envVars.map((v) => <tr key={v.name}><td><code>{v.name}</code></td><td>{v.description}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      {data.compatibility?.length > 0 && (
        <section>
          <h4>Compatibilidad con lo ya definido</h4>
          <ul>{data.compatibility.map((c) => <li key={c.message} className={c.level === 'error' ? 'err-text' : ''}>{c.message}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
