import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PAGE_LIMIT = 100;

const BUCKET_STYLES = {
  Expired: 'bg-red-100 text-red-800',
  Critical: 'bg-red-100 text-red-800',
  Monitor: 'bg-orange-100 text-orange-800',
  Safe: 'bg-green-100 text-green-800',
};

const STATUS_STYLES = {
  active: 'bg-green-100 text-green-800',
  quarantined: 'bg-amber-100 text-amber-800',
};

function getExpiryBucket(expiryDate) {
  const days = Math.ceil((new Date(expiryDate) - new Date()) / MS_PER_DAY);
  if (days <= 0) return 'Expired';
  if (days <= 30) return 'Critical';
  if (days <= 180) return 'Monitor';
  return 'Safe';
}

export function Dashboard() {
  const { user, logout } = useAuth();
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [search, category, status]);

  useEffect(() => {
    fetchBatches();
  }, [search, category, status, page]);

  async function fetchBatches() {
    try {
      setLoading(true);
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) });
      if (search) params.set('search', search);
      if (category) params.set('category', category);
      if (status) params.set('status', status);

      const data = await apiRequest(`/api/batches?${params}`);
      setBatches(data.items);
      setTotalCount(data.total || 0);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  }

  const summaryCards = [
    { label: 'Total Batches', value: batches.length, color: 'text-gray-900' },
    { label: 'Active', value: batches.filter((b) => b.status === 'active').length, color: 'text-emerald-600' },
    { label: 'Quarantined', value: batches.filter((b) => b.status === 'quarantined').length, color: 'text-amber-600' },
    {
      label: 'Critical / Expired',
      value: batches.filter((b) => ['Critical', 'Expired'].includes(getExpiryBucket(b.expiryDate))).length,
      color: 'text-red-600',
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-gray-600">FEFO &amp; Expiry Alert Overview</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600">{user.name} <span className="text-gray-400">•</span> {user.role}</span>
          <button onClick={logout} className="text-sm text-red-600 hover:text-red-800 font-medium">
            Sign out
          </button>
        </div>
      </nav>

      {error && <div className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {summaryCards.map((card) => (
          <div key={card.label} className="bg-white p-5 rounded-xl shadow border border-gray-200">
            <p className="text-sm text-gray-500 uppercase font-semibold">{card.label}</p>
            <p className={`text-2xl font-bold ${card.color}`}>{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-6 flex justify-end">
        <Link to="/import" className="px-4 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 shadow-sm flex items-center gap-2">
          ➕ Add New Batch
        </Link>
      </div>

      <div className="bg-white p-4 rounded-xl shadow border border-gray-200 mb-6 flex flex-wrap gap-4 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Search item / batch</label>
          <input
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Paracetamol"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Category</label>
          <select
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All</option>
            <option value="medicine">Medicine</option>
            <option value="lab_kit">Lab Kit</option>
            <option value="consumable">Consumable</option>
          </select>
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Status</label>
          <select
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="quarantined">Quarantined</option>
            <option value="returned_to_distributor">Returned</option>
            <option value="disposed">Disposed</option>
          </select>
        </div>
        <button
          onClick={fetchBatches}
          className="px-4 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700"
        >
          Apply
        </button>
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-hidden">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-50 border-b">
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Item</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Batch #</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Category</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Expiry</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Bucket</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Qty</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {batches.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">No batches found.</td>
              </tr>
            ) : (
              batches.map((batch) => {
                const bucket = getExpiryBucket(batch.expiryDate);
                return (
                  <tr key={batch._id} className="hover:bg-gray-50 transition">
                    <td className="px-4 py-3 text-sm text-gray-900">{batch.itemName}</td>
                    <td className="px-4 py-3 text-sm text-gray-700 font-mono">{batch.batchNumber}</td>
                    <td className="px-4 py-3 text-sm text-gray-700 capitalize">{batch.category}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{format(new Date(batch.expiryDate), 'MMM d, yyyy')}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-1 rounded text-xs font-semibold uppercase ${BUCKET_STYLES[bucket]}`}>
                        {bucket}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">{batch.quantity}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-1 rounded text-xs font-semibold ${STATUS_STYLES[batch.status] || 'bg-gray-100 text-gray-800'}`}>
                        {batch.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalCount > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm text-gray-600">
          <p className="text-gray-500">
            Showing {batches.length} of {totalCount} batch(es) — page {page} of {Math.ceil(totalCount / PAGE_LIMIT)}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={page === 1 || loading}
              className="px-3 py-1.5 rounded-md border border-gray-300 text-gray-700 disabled:opacity-50 disabled:hover:bg-white hover:bg-gray-50"
            >
              Prev
            </button>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={page * PAGE_LIMIT >= totalCount || loading}
              className="px-3 py-1.5 rounded-md border border-gray-300 text-gray-700 disabled:opacity-50 disabled:hover:bg-white hover:bg-gray-50"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {(user.role === 'pharmacist' || user.role === 'admin') && (
        <div className="mt-6 flex justify-end">
          <Link to="/dispense" className="px-4 py-2 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700">
            Go to Dispense (FEFO)
          </Link>
        </div>
      )}
    </div>
  );
}
