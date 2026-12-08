import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { download, get, post } from '../api';
import Markdown from '../components/Markdown';
import { applyFixes, planFixes } from '../applyFixes';

const STAGE_TITLES = { PROBLEM: 'Problema y usuarios', MVP: 'MVP y requisitos', DATABASE: 'Base de datos', API: 'API', FRONTEND: 'Frontend', ARCHITECTURE: 'Arquitectura' };
const issueKey = (i) => `${i.severity}|${i.message}`;

/**
 * Revisión consolidada + consistencia + documentos finales (Sprint 10).
 * Bloquea la generación si hay etapas sin aprobar, pendientes bloqueantes
 * o contradicciones entre etapas.
 */
export default function Review({ project, onChange }) {
  const [review, setReview] = useState(null);
  const [docs, setDocs] = useState([]);
  const [open, setOpen] = useState('SPECIFICATION');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState({});
  const [progress, setProgress] = useState([]);
  const canWrite = project.myRole !== 'VIEWER';
  const isOwner = project.myRole === 'OWNER';

  const load = async () => {
    try {
      const [r, d] = await Promise.all([get(`/projects/${project.id}/review`), get(`/projects/${project.id}/documents`)]);
      setReview(r);
      setDocs(d.documents);
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    load();
  }, [project.id]);

  const check = async () => {
    setBusy('check');
    setError('');
    try {
      setReview(await post(`/projects/${project.id}/review/consistency`));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const fixable = (review?.aiCheck?.upToDate ? review.aiCheck.issues : []).filter((i) => i.fixes?.length);
  const isSelected = (i) => (selected[issueKey(i)] ?? i.severity === 'error');
  const chosen = fixable.filter(isSelected);

  const runFixes = async () => {
    const { stages } = planFixes(chosen);
    if (!stages.length) return;
    const names = stages.map((k) => STAGE_TITLES[k]).join(', ');
    if (!window.confirm(`Se reabrirán y volverán a aprobar estas etapas: ${names}. La IA aplicará ${chosen.length} corrección(es) en el chat de cada etapa. ¿Continuar?`)) return;
    setBusy('fix');
    setError('');
    setProgress([]);
    const onStep = (step) =>
      setProgress((prev) => {
        const idx = prev.findIndex((p) => p.stage === step.stage && p.text === step.text);
        return idx >= 0 ? prev.map((p, k) => (k === idx ? step : p)) : [...prev, step];
      });
    try {
      const result = await applyFixes(project.id, chosen, onStep);
      if (result.review) setReview(result.review);
      else await load();
      setSelected({});
      onChange();
    } catch (err) {
      setError(err.message);
      setProgress((prev) => prev.map((p) => (p.status === 'running' ? { ...p, status: 'error' } : p)));
      await load();
    } finally {
      setBusy('');
    }
  };

  const generate = async (force = false) => {
    setBusy('docs');
    setError('');
    try {
      await post(`/projects/${project.id}/documents/generate`, force ? { force: true } : {});
      await load();
      onChange();
    } catch (err) {
      setError(err.body?.blockers ? `${err.message}: ${err.body.blockers.map((b) => b.message).join('; ')}` : err.message);
    } finally {
      setBusy('');
    }
  };

  if (!review) return <p className="muted">{error || 'Cargando revisión…'}</p>;
  const doc = docs.find((d) => d.kind === open);
  // A la derecha solo va lo que cruza etapas (roles + revisión de la IA); los
  // pendientes de cada etapa ya se ven en "Estado por etapa".
  const crossIssues = [...review.issues.filter((i) => i.kind === 'role'), ...(review.aiCheck?.issues || [])];

  return (
    <section className="review">
      <header className="stage-head">
        <div>
          <h2>Revisión final</h2>
          <p className="muted">Todas las decisiones en un solo lugar. Ideator busca contradicciones entre las etapas, recomienda cómo corregirlas y puede aplicar las correcciones. Los documentos finales se generan cuando no queda nada pendiente ni contradictorio.</p>
        </div>
        <div className="stage-actions">
          {canWrite && <button className="btn" onClick={check} disabled={Boolean(busy)}>{busy === 'check' ? 'Validando…' : 'Validar consistencia'}</button>}
          {isOwner && (
            <button className="btn primary" onClick={() => generate(false)} disabled={Boolean(busy) || !review.canGenerate}>
              {busy === 'docs' ? 'Generando documentos…' : docs.length ? 'Regenerar documentos' : 'Generar documentos'}
            </button>
          )}
          {isOwner && !review.canGenerate && review.canForce && (
            <button className="btn" onClick={() => generate(true)} disabled={Boolean(busy)}>
              Generar igual (pendientes al anexo)
            </button>
          )}
        </div>
      </header>
      {error && <p className="notice error" role="alert">{error}</p>}

      {review.canGenerate ? (
        <div className="gate gate-open">Todo listo: no hay pendientes, bloqueantes ni contradicciones. Ya puedes generar los documentos.</div>
      ) : (
        <div className="gate gate-closed">
          <strong>Para generar los documentos finales falta:</strong>
          <ol className="gate-steps">
            {(review.steps || []).map((st, k) => (
              <li key={k}>
                {st.stage ? <Link to={`../stage/${st.stage}`} relative="path">{st.text}</Link> : st.text}
              </li>
            ))}
            <li>Generar documentos</li>
          </ol>
          {review.canForce && (
            <p className="small">
              Ya van {review.reviewRounds} validaciones. Si prefieren no seguir corrigiendo, el dueño puede usar <strong>Generar igual</strong>:
              las contradicciones que quedan se listan como <strong>pendientes</strong> en el anexo de observaciones del documento, con su corrección recomendada.
            </p>
          )}
        </div>
      )}

      <div className="review-grid">
        <div>
          <h3 className="h3">Estado por etapa</h3>
          <ol className="review-stages">
            {review.stages.map((s) => (
              <li key={s.key} className={s.status === 'APPROVED' && !s.outdated && !s.needsReview ? 'done' : ''}>
                <Link to={`../stage/${s.key}`} relative="path">{s.title}</Link>
                <span className={`small ${s.needsReview || s.outdated ? 'stage-flag' : 'muted'}`}>
                  {s.needsReview
                    ? ` aprobada (v${s.approvedVersion}) · requiere revisión`
                    : s.outdated
                      ? ' desactualizada'
                      : s.status === 'APPROVED'
                        ? ` aprobada (v${s.approvedVersion})`
                        : ' sin aprobar'}
                </span>
                {s.pending.length > 0 && (
                  <ul className="small">
                    {s.pending.map((i) => <li key={i.id} className={i.type}>{i.type === 'blocking' ? <strong>Bloqueante: </strong> : <span className="muted">Abierta: </span>}{i.label}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3 className="h3">Consistencia entre etapas</h3>
          {review.aiCheck ? (
            <p className="small muted">
              Última validación con IA: {new Date(review.aiCheck.checkedAt).toLocaleString('es-CL')}
              {!review.aiCheck.upToDate && ' (desactualizada: hubo cambios después)'}
            </p>
          ) : (
            <p className="small muted">Todavía no se valida la consistencia con IA.</p>
          )}
          {crossIssues.length === 0 ? (
            <p className="small">Sin contradicciones detectadas.</p>
          ) : (
            <ul className="issues">
              {crossIssues.map((i, k) => (
                <li key={k} className={`issue-card ${i.severity}`}>
                  <div className="issue-head">
                    {isOwner && i.fixes?.length > 0 && review.aiCheck?.upToDate && (
                      <input
                        type="checkbox"
                        checked={isSelected(i)}
                        disabled={Boolean(busy)}
                        onChange={(e) => setSelected({ ...selected, [issueKey(i)]: e.target.checked })}
                        aria-label="Incluir en las correcciones"
                      />
                    )}
                    <span className="sev">{i.severity === 'error' ? 'Contradicción' : 'Sugerencia'}</span> {i.message}
                  </div>
                  {i.fixes?.length > 0 && (
                    <div className="fixes">
                      <strong className="small">Cómo corregirlo</strong>
                      <ol className="small">
                        {i.fixes.map((f, n) => (
                          <li key={n}>
                            <Link to={`../stage/${f.stage}`} relative="path">{STAGE_TITLES[f.stage] || f.stage}</Link>: {f.change}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isOwner && fixable.length > 0 && (
            <div className="fix-actions">
              <button className="btn primary small" onClick={runFixes} disabled={Boolean(busy) || !chosen.length}>
                {busy === 'fix' ? 'Aplicando correcciones…' : `Aplicar correcciones seleccionadas (${chosen.length})`}
              </button>
              <span className="small muted">Reabre las etapas afectadas, pide cada cambio a la IA y vuelve a aprobar en orden. Si algo queda pendiente, se detiene.</span>
            </div>
          )}
          {progress.length > 0 && (
            <ol className="fix-progress small" aria-live="polite">
              {progress.map((p, k) => (
                <li key={k} className={p.status}>
                  {p.status === 'running' ? '⏳' : p.status === 'done' ? '✓' : '✗'} {p.stage ? <strong>{STAGE_TITLES[p.stage]}: </strong> : null}
                  {p.status === 'error' && p.stage ? <Link to={`../stage/${p.stage}`} relative="path">{p.text}</Link> : p.text}
                </li>
              ))}
            </ol>
          )}
          <p className="small muted">Los pendientes de cada etapa se muestran a la izquierda; acá solo lo que cruza varias etapas.</p>
        </div>
      </div>

      {docs.length > 0 && (
        <section className="docs">
          <div className="side-tabs" role="tablist">
            {[
              ['SPECIFICATION', 'Especificación del producto'],
              ['ARCHITECTURE', 'Arquitectura definitiva'],
            ].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={open === k} className={open === k ? 'active' : ''} onClick={() => setOpen(k)}>{label}</button>
            ))}
            {doc && (
              <button className="btn small doc-dl" onClick={() => download(`/projects/${project.id}/documents/${open}/download`, `${open}.md`)}>
                Descargar .md
              </button>
            )}
          </div>
          {doc && (
            <>
              <p className="small muted">Generado el {new Date(doc.createdAt).toLocaleString('es-CL')}</p>
              <Markdown>{doc.content}</Markdown>
            </>
          )}
        </section>
      )}
    </section>
  );
}
