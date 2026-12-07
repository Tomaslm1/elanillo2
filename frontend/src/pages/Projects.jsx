import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post } from '../api';

const ROLE = { OWNER: 'Dueño', EDITOR: 'Editor', VIEWER: 'Lector' };

export default function Projects() {
  const nav = useNavigate();
  const [projects, setProjects] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [p, i] = await Promise.all([get('/projects'), get('/invitations')]);
      setProjects(p.projects);
      setInvitations(i.invitations);
    } catch (err) {
      setError(err.message);
      setProjects([]);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Ponle un nombre al proyecto');
    setBusy(true);
    try {
      const { project } = await post('/projects', form);
      nav(`/projects/${project.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const answer = async (id, action) => {
    try {
      await post(`/invitations/${id}/${action}`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <main className="page">
      <div className="projects-grid">
        <section>
          <h1>Tus proyectos</h1>
          {invitations.length > 0 && (
            <div className="invites">
              <h2 className="h3">Te invitaron</h2>
              {invitations.map((i) => (
                <div key={i.id} className="invite">
                  <div>
                    <strong>{i.project.name}</strong>
                    <span className="muted small"> — {i.project.createdBy?.name} te invitó como {ROLE[i.role].toLowerCase()}</span>
                  </div>
                  <div className="row">
                    <button className="btn small primary" onClick={() => answer(i.id, 'accept')}>Aceptar</button>
                    <button className="btn small ghost" onClick={() => answer(i.id, 'decline')}>Rechazar</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {projects === null ? (
            <p className="muted">Cargando…</p>
          ) : projects.length === 0 ? (
            <p className="empty">Todavía no tienes proyectos. Crea el primero con tu idea, aunque sea vaga.</p>
          ) : (
            <ul className="project-list">
              {projects.map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`} className="project-item">
                    <div>
                      <strong>{p.name}</strong>
                      {p.description && <p className="muted small clamp">{p.description}</p>}
                    </div>
                    <div className="project-meta">
                      <span className="pips" aria-label={`${p.progress.approved} de ${p.progress.total} etapas aprobadas`}>
                        {Array.from({ length: p.progress.total }, (_, i) => (
                          <i key={i} className={i < p.progress.approved ? 'on' : ''} />
                        ))}
                      </span>
                      <span className="small muted">{ROLE[p.myRole]}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="panel">
          <h2 className="h3">Proyecto nuevo</h2>
          <p className="muted small">Los proyectos son privados: solo los ven las personas que invites.</p>
          <form onSubmit={create} className="stack" noValidate>
            <label>
              Nombre
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
            </label>
            <label>
              Tu idea en una o dos frases <span className="muted">(opcional)</span>
              <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={2000} />
            </label>
            {error && <p className="notice error" role="alert">{error}</p>}
            <button className="btn primary" disabled={busy}>{busy ? 'Creando…' : 'Crear proyecto'}</button>
          </form>
        </aside>
      </div>
    </main>
  );
}
