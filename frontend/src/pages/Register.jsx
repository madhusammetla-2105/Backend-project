import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PASSWORD_RULES, validPassword } from '../utils/authValidation';

const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'pharmacist', label: 'Pharmacist' },
  { value: 'clerk', label: 'Clerk' },
];
const field = 'mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500';

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'clerk', mode: 'join', pharmacyName: '', pharmacyId: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(null);

  const updateField = (fieldName) => (e) => setForm((prev) => ({ ...prev, [fieldName]: e.target.value }));
  function selectRole(role) {
    setForm((prev) => ({ ...prev, role, mode: role === 'admin' ? prev.mode : 'join' }));
  }
  function selectMode(mode) {
    setForm((prev) => ({ ...prev, mode, ...(mode === 'create' ? { role: 'admin' } : {}) }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!validPassword(form.password)) { setError(PASSWORD_RULES); return; }
    if (form.mode === 'join' && !/^[a-fA-F0-9]{24}$/.test(form.pharmacyId.trim())) {
      setError('Enter the complete 24-character pharmacy ID shared by your pharmacy admin.');
      return;
    }
    if (form.mode === 'create' && (form.role !== 'admin' || form.pharmacyName.trim().length < 2)) {
      setError('Select the Admin role and enter a pharmacy name to create a new pharmacy.');
      return;
    }
    setLoading(true);
    try {
      const data = await register({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        ...(form.mode === 'create'
          ? { pharmacyName: form.pharmacyName.trim() }
          : { pharmacyId: form.pharmacyId.trim() }),
      });
      if (data.pending === true) {
        setPending(data.message || 'Your registration request was submitted.');
        setForm((prev) => ({ ...prev, password: '' }));
        return;
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  if (pending) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md w-full bg-white p-8 rounded-xl shadow-sm border border-gray-200">
          <h1 className="text-2xl font-bold text-gray-900">Request submitted</h1>
          <p role="status" className="mt-4 p-3 rounded-md bg-green-50 border border-emerald-200 text-green-800 text-sm">{pending}</p>
          <p className="text-sm text-gray-600 mt-4">Your pharmacy administrator must approve your membership and requested role before you can sign in or access shared inventory.</p>
          <Link to="/login" className="block mt-6 w-full text-center py-2.5 px-4 rounded-md text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700">Back to sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4 py-8">
      <div className="max-w-md w-full bg-white p-8 rounded-xl shadow-sm border border-gray-200">
        <div className="text-center mb-7">
          <h1 className="text-2xl font-bold text-gray-900">Create account</h1>
          <p className="text-gray-600 mt-2 text-sm">Create your own pharmacy or request access to an existing pharmacy's shared inventory.</p>
        </div>

        {error && <div role="alert" className="mb-6 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-name" className="block text-sm font-medium text-gray-700">Full name</label>
            <input id="register-name" type="text" autoComplete="name" minLength={2} maxLength={100} required className={field}
              value={form.name} onChange={updateField('name')} />
          </div>
          <div>
            <label htmlFor="register-email" className="block text-sm font-medium text-gray-700">Email</label>
            <input id="register-email" type="email" autoComplete="email" maxLength={254} required className={field}
              value={form.email} onChange={updateField('email')} />
          </div>
          <div>
            <label htmlFor="register-password" className="block text-sm font-medium text-gray-700">Password</label>
            <input id="register-password" type="password" autoComplete="new-password" required minLength={12} maxLength={72}
              className={field} value={form.password} onChange={updateField('password')} />
            <p className="mt-1 text-xs text-gray-500">{PASSWORD_RULES}</p>
          </div>
          <div>
            <label htmlFor="register-role" className="block text-sm font-medium text-gray-700">Role</label>
            <select id="register-role" className={field} value={form.role} onChange={(e) => selectRole(e.target.value)}>
              {ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-700">Pharmacy</legend>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="radio" name="pharmacy-mode" value="join" checked={form.mode === 'join'}
                onChange={() => selectMode('join')} className="mt-0.5" />
              <span>Join an existing pharmacy</span>
            </label>
            {form.role === 'admin' && <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="radio" name="pharmacy-mode" value="create" checked={form.mode === 'create'}
                onChange={() => selectMode('create')} className="mt-0.5" />
              <span>Create a new pharmacy</span>
            </label>}
            {form.role !== 'admin' && <p className="text-xs text-gray-500">Only the Admin role can create a new pharmacy.</p>}
          </fieldset>
          {form.mode === 'create' ? (
            <div>
              <label htmlFor="register-pharmacy-name" className="block text-sm font-medium text-gray-700">Pharmacy name</label>
              <input id="register-pharmacy-name" type="text" autoComplete="organization" minLength={2} maxLength={100} required
                className={field} value={form.pharmacyName} onChange={updateField('pharmacyName')} />
              <p className="mt-1 text-xs text-gray-500">You'll be the administrator of your new, separate pharmacy.</p>
            </div>
          ) : (
            <div>
              <label htmlFor="register-pharmacy-id" className="block text-sm font-medium text-gray-700">Pharmacy ID</label>
              <input id="register-pharmacy-id" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} required
                className={`${field} font-mono text-sm`} value={form.pharmacyId} onChange={updateField('pharmacyId')} />
              <p className="mt-1 text-xs text-gray-500">Ask the pharmacy admin for its ID. Joining requires approval before your account is active.</p>
            </div>
          )}
          <button type="submit" disabled={loading}
            className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed">
            {loading ? 'Submitting...' : 'Create account'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-gray-600">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-indigo-600 hover:text-indigo-500">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
