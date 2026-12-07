import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, post } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = cargando, null = sin sesión

  const reload = useCallback(async () => {
    try {
      const me = await get('/auth/me').catch(async (err) => {
        // /auth/me no reintenta solo: probamos refresh una vez
        if (err.status === 401 && (await fetch('/api/auth/refresh', { method: 'POST' })).ok) return get('/auth/me');
        throw err;
      });
      setUser(me.profile || { id: me.user.sub, email: me.user.username, name: me.user.username, role: me.user.role });
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    reload();
    const onLogout = () => setUser(null);
    window.addEventListener('ideator:logout', onLogout);
    return () => window.removeEventListener('ideator:logout', onLogout);
  }, [reload]);

  const login = async (email, password) => {
    const res = await post('/auth/login', { email, password });
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    await post('/auth/logout').catch(() => null);
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, login, logout, reload }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
