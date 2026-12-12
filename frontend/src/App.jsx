import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { PrivateRoute } from './components/PrivateRoute';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { ImportBatches } from './pages/ImportBatches';
import { Dispense } from './pages/Dispense';
import { Audit } from './pages/Audit';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route element={<PrivateRoute />}>
            <Route element={<Layout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route element={<PrivateRoute allowedRoles={['clerk', 'pharmacist', 'admin']} />}>
                <Route path="/import" element={<ImportBatches />} />
                <Route path="/receive" element={<Navigate to="/import" replace />} />
              </Route>
              <Route element={<PrivateRoute allowedRoles={['pharmacist', 'admin']} />}>
                <Route path="/dispense" element={<Dispense />} />
                <Route path="/audit" element={<Audit />} />
              </Route>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
