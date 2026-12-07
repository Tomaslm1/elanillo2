import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import AuthShell from '../components/AuthShell';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(loc.state?.email || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(params.get('error') || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) return setError('Ingresa tu email y contraseña');
    setBusy(true);
    try {
      await login(email.trim(), password);
      nav(loc.state?.from || '/projects', { replace: true });
    } catch (err) {
      setError(err.status === 401 ? 'Email o contraseña incorrectos' : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Inicia sesión"
      footer={<>¿No tienes cuenta? <Link to="/register">Crea una</Link></>}
    >
      {loc.state?.registered && <p className="notice ok">Cuenta creada. Inicia sesión para continuar.</p>}
      {loc.state?.reset && <p className="notice ok">Contraseña actualizada. Ya puedes entrar.</p>}
      <form onSubmit={submit} noValidate className="stack">
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <div className="or"><span>o</span></div>
      <a className="btn google" href="/api/auth/google?redirect=1">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.2 13.6 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.8-5.8l-7.4-5.7c-2.1 1.4-4.8 2.2-8.4 2.2-6.4 0-11.8-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg>
        Entrar con Google
      </a>
      <p className="center small"><Link to="/forgot-password">Olvidé mi contraseña</Link></p>
    </AuthShell>
  );
}
