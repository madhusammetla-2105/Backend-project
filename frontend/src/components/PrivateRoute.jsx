import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Guards routes by authentication and optional allowedRoles list.
 */
export function PrivateRoute({ allowedRoles = [] }) {
  const { user, token, checking } = useAuth();
  const location = useLocation();

  if (checking) {
    return <p role="status" className="min-h-screen grid place-items-center text-gray-600">Checking session…</p>;
  }
  if (!token || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (allowedRoles.length && !allowedRoles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
