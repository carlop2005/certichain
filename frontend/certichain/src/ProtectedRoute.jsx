import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, ROLE_HOME } from './AuthContext';

export function ProtectedRoute({ allowedRole, children }) {
  const { isAuthenticated, role } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/accesso" state={{ from: location }} replace />;
  }

  if (allowedRole && role !== allowedRole) {
    return <Navigate to={ROLE_HOME[role] || '/'} replace />;
  }

  return children;
}