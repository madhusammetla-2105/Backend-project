import { createContext, useContext, useReducer, useEffect } from 'react';
import { apiRequest } from '../api/index';

function isTokenExpired(token) {
  if (!token) return true;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return typeof payload.exp === 'number' && Date.now() >= payload.exp * 1000;
  } catch {
    return true;
  }
}

function getInitialAuthState() {
  const token = localStorage.getItem('token') || '';
  const user = JSON.parse(localStorage.getItem('user') || 'null');
  if (!token || !user || isTokenExpired(token)) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    return { token: '', user: null, loading: false, error: null };
  }
  return { token, user, loading: false, error: null };
}

function authReducer(state, action) {
  switch (action.type) {
    case 'REQUEST':
      return { ...state, loading: true, error: null };
    case 'SUCCESS':
      localStorage.setItem('token', action.payload.token);
      localStorage.setItem('user', JSON.stringify(action.payload.user));
      return { ...state, token: action.payload.token, user: action.payload.user, loading: false, error: null };
    case 'FAILURE':
    case 'LOGOUT':
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      return { ...state, token: '', user: null, loading: false, error: action.type === 'FAILURE' ? action.payload : null };
    default:
      return state;
  }
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, undefined, getInitialAuthState);

  useEffect(() => {
    const onUnauthorized = () => dispatch({ type: 'LOGOUT' });
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, []);

  async function authenticate(endpoint, payload) {
    dispatch({ type: 'REQUEST' });
    try {
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      dispatch({ type: 'SUCCESS', payload: data });
      return data;
    } catch (err) {
      dispatch({ type: 'FAILURE', payload: err.message });
      throw err;
    }
  }

  const login = (email, password) => authenticate('/api/auth/login', { email, password });
  const register = (userData) => authenticate('/api/auth/register', userData);
  const logout = () => dispatch({ type: 'LOGOUT' });

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
