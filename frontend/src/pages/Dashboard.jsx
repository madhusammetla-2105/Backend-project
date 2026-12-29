import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { formatExpiry, expiryBucket } from '../utils/inventory';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';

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
  const [summary, setSummary] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) });
        if (search.trim()) params.set('search', search.trim());
        if (category) params.set('category', category);
        if (status) params.set('status', status);
        const data = await apiRequest(`/api/batches?${params}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setBatches(data.items || []);
        setTotalCount(data.total ?? 0);
        setSummary(data.summary || null);
        const lastPage = Math.max(1, Math.ceil((data.total ?? 0) / PAGE_LIMIT));
        if (page > lastPage) setPage(lastPage);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err.message || 'Failed to load batches');
        setBatches([]);
        setSummary(null);
        setTotalCount(0);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, category, status, page, refresh]);

  async function removeBatch(batch) {
    if (!window.confirm(`Remove batch ${batch.batchNumber} from inventory? This action is recorded in the audit log.`)) return;
    setDeletingId(batch._id);
    setError('');
    try {
      await apiRequest(`/api/batches/${encodeURIComponent(batch._id)}`, { method: 'DELETE' });
      setRefresh((v) => v + 1);
    } catch (err) {
      setError(err.message || 'Unable to remove batch');
    } finally {
      setDeletingId(null);
    }
  }

  const summaryCards = [
    { label: 'Total Batches', value: summary?.total, color: 'text-gray-900' },
    { label: 'Active', value: summary?.active, color: 'text-emerald-600' },
    { label: 'Quarantined', value: summary?.quarantined, color: 'text-amber-600' },
    { label: 'Critical / Expired', value: summary?.criticalExpired, color: 'text-red-600' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex flex-wrap items-center justify-between gap-2 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-gray-600">{user.pharmacyName} · Shared inventory and expiry alerts</p>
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
            <p className={`text-2xl font-bold ${card.color}`}>{card.value ?? "—"}</p>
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
          <label htmlFor="batch-search" className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Search item / batch</label>
          <input
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            id="batch-search" maxLength={120}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="e.g. Paracetamol"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label htmlFor="batch-category" className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Category</label>
          <select
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            id="batch-category"
            value={category}
            onChange={(e) => { setCategory(e.target.value); setPage(1); }}
          >
            <option value="">All</option>
            <option value="medicine">Medicine</option>
            <option value="lab_kit">Lab Kit</option>
            <option value="consumable">Consumable</option>
          </select>
        </div>
        <div className="flex-1 min-w-[180px]">
          <label htmlFor="batch-status" className="block text-xs text-gray-500 mb-1 uppercase font-semibold">Status</label>
          <select
            className="w-full px-3 py-2 rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500"
            id="batch-status"
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="quarantined">Quarantined</option>
            <option value="returned_to_distributor">Returned</option>
            <option value="disposed">Disposed</option>
          </select>
        </div>
        <button
          onClick={() => { setPage(1); setRefresh((v) => v + 1); }}
          className="px-4 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700"
        >
          Apply
        </button>
      </div>

      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-x-auto">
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
              {user.role === "admin" && <th className="px-4 py-3 text-sm font-semibold text-gray-600">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {loading ? (
              <tr><td colSpan={user.role === 'admin' ? 8 : 7} className="px-4 py-8 text-center text-gray-500">Loading batches…</td></tr>
            ) : batches.length === 0 ? (
              <tr>
                <td colSpan={user.role === "admin" ? 8 : 7} className="px-4 py-8 text-center text-gray-500">No batches found.</td>
              </tr>
            ) : (
              batches.map((batch) => {
                const bucket = batch.expiryBucket || expiryBucket(batch.expiryDate);
                return (
                  <tr key={batch._id} className="hover:bg-gray-50 transition">
                    <td className="px-4 py-3 text-sm text-gray-900">{batch.itemName}</td>
                    <td className="px-4 py-3 text-sm text-gray-700 font-mono">{batch.batchNumber}</td>
                    <td className="px-4 py-3 text-sm text-gray-700 capitalize">{batch.category}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{formatExpiry(batch.expiryDate)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-1 rounded text-xs font-semibold uppercase ${BUCKET_STYLES[bucket] || "bg-gray-100 text-gray-800"}`}>
                        {bucket}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">{batch.quantity}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-1 rounded text-xs font-semibold ${STATUS_STYLES[batch.status] || 'bg-gray-100 text-gray-800'}`}>
                        {batch.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    {user.role === 'admin' && <td className="px-4 py-3 text-sm">
                      <button type="button" disabled={deletingId !== null} onClick={() => removeBatch(batch)} className="text-red-600 hover:text-red-700 disabled:opacity-50" aria-label={`Delete batch ${batch.batchNumber}`}>Delete</button>
                    </td>}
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

      {user.role === 'pharmacist' && (
        <div className="mt-6 flex justify-end">
          <Link to="/dispense" className="px-4 py-2 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700">
            Go to Dispense (FEFO)
          </Link>
        </div>
      )}
    </div>
  );
}
