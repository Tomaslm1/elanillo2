import { useState } from 'react';
import { del, post } from '../api';

const ROLE = { OWNER: 'Dueño', EDITOR: 'Editor', VIEWER: 'Lector' };

/**
 * Colaboradores (SCRUM-28): invitar por email con un rol y ver si la
 * invitación está pendiente o aceptada. El formulario solo lo ve el dueño.
 */
export default function Team({ project, onChange }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('EDITOR');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwner = project.myRole === 'OWNER';

  const invite = async (e) => {
    e.preventDefault();
    setError('');
    setOk('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Escribe un email válido');
    setBusy(true);
    try {
      await post(`/projects/${project.id}/invite`, { email: email.trim(), role });
      setOk(`Invitación enviada a ${email.trim()}. Le aparecerá en su lista de proyectos.`);
      setEmail('');
      onChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m) => {
    if (!window.confirm(`¿Quitar a ${m.user.name} del proyecto?`)) return;
    try {
      await del(`/projects/${project.id}/members/${m.id}`);
      onChange();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="team">
      <h2>Equipo</h2>
      <p className="muted">Dueño: aprueba etapas e invita. Editor: conversa con la IA y edita. Lector: solo mira.</p>

      {isOwner && (
        <form onSubmit={invite} className="invite-form" noValidate>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@uai.cl" />
          </label>
          <label>
            Rol
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="EDITOR">Editor</option>
              <option value="VIEWER">Lector</option>
            </select>
          </label>
          <button className="btn primary" disabled={busy}>{busy ? 'Invitando…' : 'Invitar'}</button>
        </form>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      {ok && <p className="notice ok">{ok}</p>}

      <table className="table members">
        <thead><tr><th>Persona</th><th>Rol</th><th>Estado</th>{isOwner && <th />}</tr></thead>
        <tbody>
          {project.members.map((m) => (
            <tr key={m.id}>
              <td><strong>{m.user.name}</strong><br /><span className="small muted">{m.user.email}</span></td>
              <td>{ROLE[m.role]}</td>
              <td><span className={`status s-${m.status}`}>{m.status === 'ACCEPTED' ? 'Aceptada' : 'Pendiente'}</span></td>
              {isOwner && <td>{m.role !== 'OWNER' && <button className="btn tiny ghost" onClick={() => remove(m)}>Quitar</button>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
