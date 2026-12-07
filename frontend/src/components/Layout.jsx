import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';

export default function Layout() {
  const { user, logout } = useAuth();
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/projects" className="brand">
          <span className="brand-mark">▲</span> Ideator
        </Link>
        <div className="topbar-user">
          <span className="muted small">{user?.name || user?.email}</span>
          <button className="btn ghost small" onClick={logout}>Cerrar sesión</button>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
