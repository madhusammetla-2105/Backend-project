import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/index';
import { formatExpiry, expiryBucket } from '../utils/inventory';

const LIMIT = 100;
const field = 'mt-1 block w-full rounded-md border-gray-300 focus:ring-indigo-500 focus:border-indigo-500';

export function Dispense() {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dispenseId, setDispenseId] = useState('');
  const [dispenseQty, setDispenseQty] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    async function loadBatches() {
      setLoading(true);
      try {
        const query = new URLSearchParams({ status, page: String(page), limit: String(LIMIT), sortBy: 'expiryDate', order: 'asc' });
        const data = await apiRequest(`/api/batches?${query}`, { signal: abort.signal });
        if (!abort.signal.aborted) {
          setBatches(data.items || []);
          setTotal(data.total ?? 0);
          const lastPage = Math.max(1, Math.ceil((data.total ?? 0) / LIMIT));
          if (page > lastPage) setPage(lastPage);
        }
      } catch (err) {
        if (!abort.signal.aborted) {
          setError(err.message || 'Failed to load batches');
          setBatches([]);
          setTotal(0);
        }
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }
    loadBatches();
    return () => abort.abort();
  }, [status, page, refresh]);

  async function handleDispense(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!Number.isSafeInteger(Number(dispenseQty)) || Number(dispenseQty) <= 0 || Number(dispenseQty) > 1000000000) {
      setError('Quantity must be a positive whole number up to 1,000,000,000.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest(`/api/batches/${encodeURIComponent(dispenseId.trim())}/dispense`, {
        method: 'PUT',
        body: JSON.stringify({ quantity: Number(dispenseQty) }),
      });
      setNotice(data.message || 'Stock dispensed successfully.');
      setDispenseId('');
      setDispenseQty('');
    } catch (err) {
      setError(err.message || 'Dispense failed');
    } finally {
      setRefresh((v) => v + 1);
      setBusy(false);
    }
  }

  async function runBatchAction(batch, action) {
    const description = action === 'quarantine' ? 'Quarantine this batch?' : 'Return this entire batch to the distributor?';
    if (!window.confirm(description)) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest(`/api/batches/${encodeURIComponent(batch._id)}/${action}`, { method: 'PUT' });
      setNotice(data.message || (action === 'quarantine' ? 'Batch quarantined.' : 'Batch returned.'));
    } catch (err) {
      setError(err.message || 'Batch action failed');
    } finally {
      setRefresh((v) => v + 1);
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex flex-wrap gap-2 items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dispense (FEFO)</h1>
          <p className="text-gray-600">First Expired, First Out — dispense the earliest eligible batch of each item.</p>
        </div>
        <Link to="/dashboard" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium">← Back to Dashboard</Link>
      </nav>

      {error && <div role="alert" className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}
      {notice && <div role="status" className="mb-4 p-3 rounded bg-green-50 text-green-800 text-sm border border-green-200">{notice}</div>}

      <div className="bg-white p-5 rounded-xl shadow border border-gray-200 mb-6 max-w-md">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-3">Dispense quantity</h3>
        <form onSubmit={handleDispense} className="space-y-3">
          <div>
            <label htmlFor="dispense-batch" className="block text-xs text-gray-500">Batch number</label>
            <input id="dispense-batch" maxLength={120} type="text" required className={field} value={dispenseId}
              onChange={(e) => setDispenseId(e.target.value)} placeholder="e.g. SW091" />
          </div>
          <div>
            <label htmlFor="dispense-quantity" className="block text-xs text-gray-500">Quantity</label>
            <input id="dispense-quantity" type="number" min="1" max="1000000000" step="1" required className={field} value={dispenseQty}
              onChange={(e) => setDispenseQty(e.target.value)} />
          </div>
          <button type="submit" disabled={busy} className="w-full py-2 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50">
            {busy ? 'Please wait...' : 'Confirm Dispense'}
          </button>
          <p className="text-xs text-gray-500">Dispensing is blocked for expired, critical (within 30 days of expiry), quarantined, or later-expiring stock when an earlier eligible batch exists.</p>
        </form>
      </div>

      <div className="flex items-center justify-between mb-3">
        <div>
          <label htmlFor="dispense-status" className="text-xs font-semibold text-gray-500 uppercase">Stock status</label>
          <select id="dispense-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="ml-2 px-3 py-2 rounded-md border border-gray-300">
            <option value="active">Active</option>
            <option value="quarantined">Quarantined</option>
          </select>
        </div>
        <button onClick={() => setRefresh((v) => v + 1)} disabled={loading || busy} type="button" className="text-sm text-indigo-600 disabled:opacity-50">Refresh</button>
      </div>
      <div className="bg-white rounded-xl shadow border border-gray-200 overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-50 border-b">
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Item</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Batch #</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Expiry</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Qty</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">FEFO eligibility</th>
              <th className="px-4 py-3 text-sm font-semibold text-gray-600">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">Loading...</td></tr>
            ) : batches.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">No {status} batches.</td></tr>
            ) : batches.map((batch) => {
              const bucket = batch.expiryBucket || expiryBucket(batch.expiryDate);
              const expiryBlocked = ['Expired', 'Critical'].includes(bucket);
              const eligible = batch.dispensable === true && batch.fefoNext === true;
              const reason = batch.dispenseBlockedReason || (expiryBlocked ? `${bucket} — blocked` : batch.status !== 'active' ? 'Not active' : 'Earlier eligible stock first');
              return (
                <tr key={batch._id} className={expiryBlocked ? 'bg-red-50' : 'hover:bg-gray-50 transition'}>
                  <td className="px-4 py-3 text-sm text-gray-900">{batch.itemName}</td>
                  <td className="px-4 py-3 text-sm text-gray-700 font-mono">{batch.batchNumber}</td>
                  <td className="px-4 py-3 text-sm text-gray-700">
                    {formatExpiry(batch.expiryDate)}
                    {expiryBlocked && <span className="block text-red-600 text-xs font-semibold">{bucket}</span>}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-700">{batch.quantity}</td>
                  <td className="px-4 py-3 text-xs">
                    {eligible ? (
                      <span className="text-emerald-600 font-semibold">Eligible · next batch</span>
                    ) : <span className="text-red-600">{reason}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 flex-wrap">
                      {eligible && <button type="button" onClick={() => setDispenseId(batch.batchNumber)} disabled={busy}
                        className="px-2 py-1 rounded text-xs border border-indigo-200 text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">Select</button>}
                      {batch.status === 'active' && <button type="button" onClick={() => runBatchAction(batch, 'quarantine')} disabled={busy}
                        className="px-2 py-1 rounded text-xs border border-amber-300 text-amber-700 hover:bg-amber-50 disabled:opacity-50">Quarantine</button>}
                      {['active', 'quarantined'].includes(batch.status) && <button type="button" onClick={() => runBatchAction(batch, 'return')} disabled={busy}
                        className="px-2 py-1 rounded text-xs border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">Return</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {total > LIMIT && <div className="mt-4 flex gap-4 items-center justify-between text-sm text-gray-600">
        <span>Page {page} of {Math.ceil(total / LIMIT)}</span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((v) => v - 1)}
            className="px-3 py-1.5 border rounded disabled:opacity-50">Prev</button>
          <button type="button" disabled={page * LIMIT >= total || loading} onClick={() => setPage((v) => v + 1)}
            className="px-3 py-1.5 border rounded disabled:opacity-50">Next</button>
        </div>
      </div>}
    </div>
  );
}
