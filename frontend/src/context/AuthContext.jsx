import { createContext, useContext, useReducer, useEffect } from 'react';
import { apiRequest } from '../api/index';

const initialState = {
  token: localStorage.getItem('token') || '',
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  loading: false,
  error: null,
};

const authReducer = (state, action) => {
  switch (action.type) {
    case 'REQUEST':
      return { ...state, loading: true, error: null };
    case 'SUCCESS':
      localStorage.setItem('token', action.payload.token);
      localStorage.setItem('user', JSON.stringify(action.payload.user));
      return { ...state, token: action.payload.token, user: action.payload.user, loading: false, error: null };
    case 'FAILURE':
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      return { ...state, token: '', user: null, loading: false, error: action.payload };
    case 'LOGOUT':
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      return { ...state, token: '', user: null, loading: false, error: null };
    default:
      return state;
  }
};

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, initialState);

  useEffect(() => {
    if (!state.token && state.user) {
      dispatch({ type: 'LOGOUT' });
    }
  }, []);

  const login = async (email, password) => {
    dispatch({ type: 'REQUEST' });
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      dispatch({ type: 'SUCCESS', payload: data });
      return data;
    } catch (err) {
      dispatch({ type: 'FAILURE', payload: err.message });
      throw err;
    }
  };

  const register = async (userData) => {
    dispatch({ type: 'REQUEST' });
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(userData),
      });
      dispatch({ type: 'SUCCESS', payload: data });
      return data;
    } catch (err) {
      dispatch({ type: 'FAILURE', payload: err.message });
      throw err;
    }
  };

  const logout = () => dispatch({ type: 'LOGOUT' });

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
