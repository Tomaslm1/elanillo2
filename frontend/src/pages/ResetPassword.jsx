import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../api';
import AuthShell from '../components/AuthShell';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('La contraseña debe tener al menos 8 caracteres');
    if (password !== confirm) return setError('Las contraseñas no coinciden');
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password });
      nav('/login', { replace: true, state: { reset: true } });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Link incompleto" footer={<Link to="/forgot-password">Pedir un link nuevo</Link>}>
        <p className="notice error">Al link le falta el código de recuperación. Pide uno nuevo.</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Elige una contraseña nueva" footer={<Link to="/forgot-password">Pedir un link nuevo</Link>}>
      <form onSubmit={submit} noValidate className="stack">
        <label>
          Contraseña nueva
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          Repítela
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar contraseña'}</button>
      </form>
    </AuthShell>
  );
}
