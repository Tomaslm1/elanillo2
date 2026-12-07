import { useCallback, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { get } from '../api';
import StageView from './StageView';
import Review from './Review';
import Team from './Team';
import History from './History';
import ProjectTests from './ProjectTests';
import Brief from './Brief';

const STATUS_TEXT = (s) =>
  s.needsReview ? 'Requiere revisión' : s.outdated ? 'Desactualizada' : s.status === 'APPROVED' ? 'Aprobada' : s.locked ? 'Bloqueada' : s.progress.blocking ? `${s.progress.blocking} bloqueantes` : s.version ? 'En curso' : 'Sin empezar';

export default function Workspace() {
  const { projectId } = useParams();
  const location = useLocation();
  const [project, setProject] = useState(null);
  const [stages, setStages] = useState(null);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([get(`/projects/${projectId}`), get(`/projects/${projectId}/stages`)]);
      setProject(p.project);
      setStages(s.stages);
      setAiConfigured(s.aiConfigured);
    } catch (err) {
      setError(err.status === 404 ? 'Este proyecto no existe o no tienes acceso.' : err.message);
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (error) return <main className="page"><p className="notice error">{error}</p></main>;
  if (!project || !stages) return <main className="page"><p className="muted">Cargando proyecto…</p></main>;

  const current = stages.find((s) => s.status !== 'APPROVED' || s.outdated || s.needsReview) || stages[stages.length - 1];

  return (
    <div className="workspace">
      <header className="ws-head">
        <div>
          <h1 className="ws-title">{project.name}</h1>
          {project.description && <p className="muted small clamp">{project.description}</p>}
        </div>
        <nav className="ws-tabs" aria-label="Secciones del proyecto">
          <NavLink to={`stage/${current.key}`} className={({ isActive }) => (isActive || location.pathname.includes('/stage/') ? 'active' : '')}>Etapas</NavLink>
          <NavLink to="brief">Documento base</NavLink>
          <NavLink to="tests">Pruebas</NavLink>
          <NavLink to="review">Revisión final</NavLink>
          <NavLink to="team">Equipo</NavLink>
          <NavLink to="history">Historial</NavLink>
        </nav>
      </header>

      {!aiConfigured && (
        <p className="notice error">La IA no está configurada en el servidor: faltan las variables AZURE_OPENAI_* en backend/.env.</p>
      )}

      <div className="ws-body">
        <nav className="rail" aria-label="Etapas">
          <ol>
            {stages.map((s, i) => (
              <li key={s.key}>
                <NavLink
                  to={`stage/${s.key}`}
                  className={`rail-step ${s.status === 'APPROVED' && !s.outdated && !s.needsReview ? 'done' : ''} ${s.locked ? 'locked' : ''} ${s.outdated || s.needsReview ? 'outdated' : ''} ${s.progress.blocking || s.needsReview ? 'blocked' : ''}`}
                >
                  <span className="rail-num">{s.status === 'APPROVED' && !s.outdated && !s.needsReview ? '✓' : s.needsReview ? '!' : i + 1}</span>
                  <span className="rail-text">
                    <span className="rail-title">{s.title}</span>
                    <span className="rail-status">{STATUS_TEXT(s)}</span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ol>
        </nav>

        <div className="ws-main">
          <Routes>
            <Route index element={<Navigate to={`stage/${current.key}`} replace />} />
            <Route path="stage/:stageKey" element={<StageView project={project} stages={stages} onChange={refresh} />} />
            <Route path="brief" element={<Brief project={project} onChange={refresh} />} />
            <Route path="tests" element={<ProjectTests project={project} />} />
            <Route path="review" element={<Review project={project} onChange={refresh} />} />
            <Route path="team" element={<Team project={project} onChange={refresh} />} />
            <Route path="history" element={<History projectId={projectId} />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
