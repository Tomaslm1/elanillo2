import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { post } from '../api';
import AuthShell from '../components/AuthShell';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Register() {
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const validate = () => {
    const e = {};
    if (!form.name.trim()) e.name = 'Escribe tu nombre';
    if (!EMAIL_RE.test(form.email.trim())) e.email = 'Escribe un email válido';
    if (form.password.length < 8) e.password = 'Mínimo 8 caracteres';
    if (form.confirm !== form.password) e.confirm = 'Las contraseñas no coinciden';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setServerError('');
    if (!validate()) return;
    setBusy(true);
    try {
      await post('/auth/register', { name: form.name.trim(), email: form.email.trim(), password: form.password });
      nav('/login', { replace: true, state: { registered: true, email: form.email.trim() } });
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const field = (k, label, type, auto) => (
    <label>
      {label}
      <input type={type} autoComplete={auto} value={form[k]} onChange={set(k)} aria-invalid={Boolean(errors[k])} />
      {errors[k] && <span className="field-error">{errors[k]}</span>}
    </label>
  );

  return (
    <AuthShell title="Crea tu cuenta" footer={<>¿Ya tienes cuenta? <Link to="/login">Inicia sesión</Link></>}>
      <form onSubmit={submit} noValidate className="stack">
        {field('name', 'Nombre', 'text', 'name')}
        {field('email', 'Email', 'email', 'email')}
        {field('password', 'Contraseña', 'password', 'new-password')}
        {field('confirm', 'Repite la contraseña', 'password', 'new-password')}
        {serverError && <p className="notice error" role="alert">{serverError}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta'}</button>
      </form>
    </AuthShell>
  );
}
