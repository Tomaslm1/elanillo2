import { useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api';
import AuthShell from '../components/AuthShell';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) return setError('Escribe el email de tu cuenta');
    setBusy(true);
    try {
      setResult(await post('/auth/forgot-password', { email: email.trim() }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Recupera tu contraseña"
      lead="Te mandaremos un link para elegir una nueva. Dura 30 minutos."
      footer={<Link to="/login">Volver a iniciar sesión</Link>}
    >
      {result ? (
        <div className="stack">
          <p className="notice ok">{result.message}</p>
          {result.resetUrl && (
            <p className="notice">
              Modo desarrollo (aún no hay envío de correos): <a href={result.resetUrl}>abrir el link de recuperación</a>
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="stack">
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p className="notice error" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar link'}</button>
        </form>
      )}
    </AuthShell>
  );
}
