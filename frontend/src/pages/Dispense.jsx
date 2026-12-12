import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';
import { format } from 'date-fns';

export const Dispense = () => {
  const { user } = useAuth();
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dispenseId, setDispenseId] = useState('');
  const [dispenseQty, setDispenseQty] = useState('');

  useEffect(() => {
    loadBatches();
  }, []);

  const loadBatches = async () => {
    try {
      const data = await apiRequest('/api/batches?status=active&limit=100&sortBy=expiryDate&order=asc');
      setBatches(data.items);
    } catch (err) {
      setError(err.message || 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  const handleDispense = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/batches/${dispenseId}/dispense`, {
        method: 'PUT',
        body: JSON.stringify({ quantity: Number(dispenseQty) }),
      });
      await loadBatches();
      setDispenseId(''); setDispenseQty('');
    } catch (err) {
      setError(err.message || 'Dispense failed');
    }
  };

  const handleQuarantine = async (id) => {
    if (!window.confirm('Quarantine this batch?')) return;
    try {
      await apiRequest(`/api/batches/${id}/quarantine`, { method: 'PUT' });
      await loadBatches();
    } catch (err) {
      setError(err.message || 'Quarantine failed');
    }
  };

  const handleReturn = async (id) => {
    if (!window.confirm('Return to distributor?')) return;
    try {
      await apiRequest(`/api/batches/${id}/return`, { method: 'PUT' });
      await loadBatches();
    } catch (err) {
      setError(err.message || 'Return failed');
    }
  };

  const now = new Date();
  const expired = (d) => new Date(d) <= now;

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dispense (FEFO)</h1>
          <p className="text-gray-600">First Expired, First Out — dispense earliest valid batch</p>
        </div>
        <Link to="/dashboard" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium">← Back to Dashboard</Link>
      </nav>

      {error && <div className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}

      {/* Dispense form */}
      <div className="bg-white p-5 rounded-xl shadow border border-gray-200 mb-6 max-w-md">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-3">Dispense quantity</h3>
        <form onSubmit={handleDispense} className="space-y-3">
          <div>
            <label className="block text-xs text-gray-500">Batch number</label>
            <input
              type="text" required
              className="mt-1 block w-full rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
              value={dispenseId} onChange={(e) => setDispenseId(e.target.value)}
              placeholder="e.g. SW091"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500">Quantity</label>
            <input
              type="number" min="1" required
              className="mt-1 block w-full rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
              value={dispenseQty} onChange={(e) => setDispenseQty(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700"
          >
            Confirm Dispense
          </button>
          <p className="text-xs text-gray-500">Blocked if batch is not active or has expired.</p>
        </form>
      </div>

      {/* Active batches table (FEFO order) */}
      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-50 border-b">
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Item</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Batch #</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Expiry</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Qty</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {loading ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">Loading...</td></tr>
            ) : batches.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">No active batches.</td></tr>
            ) : (
              batches.map((batch) => (
                <tr key={batch._id} className={expired(batch.expiryDate) ? 'bg-red-50' : 'hover:bg-gray-50 transition'}>
                  <td className="px-4 py-3 text-sm text-gray-900">{batch.itemName}</td>
                  <td className="px-4 py-3 text-sm text-gray-700 font-mono">{batch.batchNumber}</td>
                  <td className="px-4 py-3 text-sm text-gray-700">
                    {expired(batch.expiryDate) ? (
                      <span className="text-red-600 font-semibold">EXPIRED {format(new Date(batch.expiryDate), 'MMM d, yyyy')}</span>
                    ) : (
                      format(new Date(batch.expiryDate), 'MMM d, yyyy')
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-700">{batch.quantity}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      {expired(batch.expiryDate) ? (
                        <span className="text-xs text-red-600 font-semibold">Blocked</span>
                      ) : (
                        <button
                          onClick={() => handleQuarantine(batch._id)}
                          className="px-2 py-1 rounded text-xs border border-amber-300 text-amber-700 hover:bg-amber-50"
                        >
                          Quarantine
                        </button>
                      )}
                      <button
                        onClick={() => handleReturn(batch._id)}
                        className="px-2 py-1 rounded text-xs border border-gray-300 text-gray-700 hover:bg-gray-50"
                      >
                        Return
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
