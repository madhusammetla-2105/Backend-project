import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';

export const ReceiveBatch = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    itemName: '', category: 'medicine', batchNumber: '', supplier: '',
    shelfLocation: '', quantity: '', expiryDate: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(''); setSuccess(''); setWarning(null);
    setLoading(true);
    try {
      const data = await apiRequest('/api/batches', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          quantity: Number(form.quantity),
          expiryDate: form.expiryDate,
        }),
      });
      setSuccess(data.message || 'Batch received');
      if (data.outOfOrderWarning) setWarning(data.warning);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Failed to receive batch');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Receive Batch</h1>
          <p className="text-gray-600">Add new medicine / lab-kit stock</p>
        </div>
        <Link to="/dashboard" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium">← Back to Dashboard</Link>
      </nav>

      {error && <div className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}
      {success && <div className="mb-4 p-3 rounded bg-green-50 text-green-700 text-sm border border-green-100">{success}</div>}
      {warning && (
        <div className="mb-4 p-3 rounded bg-amber-50 text-amber-700 text-sm border border-amber-100">
          ⚠️ {warning}
        </div>
      )}

      <div className="max-w-2xl bg-white p-6 rounded-xl shadow border border-gray-200">
        <form onSubmit={handleSubmit} className="space-y-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700">Item name</label>
            <input
              type="text" required
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })}
              placeholder="e.g. Paracetamol 500mg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700">Batch number</label>
            <input
              type="text" required
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })}
              placeholder="e.g. PAR-2025-001"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Category</label>
            <select
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              <option value="medicine">Medicine</option>
              <option value="lab_kit">Lab Kit</option>
              <option value="consumable">Consumable</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Supplier</label>
            <input
              type="text"
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              placeholder="Supplier name"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Shelf location</label>
            <input
              type="text"
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.shelfLocation} onChange={(e) => setForm({ ...form, shelfLocation: e.target.value })}
              placeholder="e.g. A-1-01"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Quantity</label>
            <input
              type="number" min="0" required
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Expiry date</label>
            <input
              type="date" required
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
              value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
            />
          </div>
          <div className="md:col-span-2 flex gap-3">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? 'Receiving...' : 'Receive Batch'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="flex-1 py-2.5 rounded-md border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>

        <div className="mt-6 pt-6 border-t border-gray-200">
          <h3 className="text-sm font-semibold text-gray-600 uppercase mb-3">FEFO reminder</h3>
          <p className="text-sm text-gray-600">
            When receiving, the system warns if this batch expires earlier than existing active stock of the same item. As a pharmacist, dispense the earliest-expiry active batch first.
          </p>
        </div>
      </div>
    </div>
  );
};
