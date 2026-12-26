import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, apiDownload } from '../api/index';

export function Audit() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    fetchSummary();
  }, []);

  async function fetchSummary() {
    try {
      const data = await apiRequest('/api/batches/audit/summary');
      setSummary(data);
    } catch (err) {
      setError(err.message || 'Failed to load audit summary');
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      await apiDownload('/api/batches/audit/export', 'batch_audit.log.gz');
    } catch (err) {
      setError(err.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  if (!['pharmacist', 'admin'].includes(user.role)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="bg-white p-8 rounded-xl shadow border border-gray-200 text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Access denied</h2>
          <p className="text-gray-600">Audit panel is restricted to pharmacist and admin roles.</p>
        </div>
      </div>
    );
  }

  const eventCards = [
    { label: 'Quarantine events', value: summary?.counts.QUARANTINE_BATCH ?? 0, box: 'bg-amber-50 border-amber-200', title: 'text-amber-600', count: 'text-amber-800' },
    { label: 'Blocked expired', value: summary?.counts.BLOCKED_EXPIRED ?? 0, box: 'bg-red-50 border-red-200', title: 'text-red-600', count: 'text-red-800' },
    { label: 'Returns initiated', value: summary?.counts.RETURN_INITIATED ?? 0, box: 'bg-orange-50 border-orange-200', title: 'text-orange-600', count: 'text-orange-800' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Compliance &amp; Audit</h1>
          <p className="text-gray-600">Append-only audit trail &amp; .gz export</p>
        </div>
      </nav>

      {error && <div className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white p-5 rounded-xl shadow border border-gray-200">
          <p className="text-sm text-gray-500 uppercase font-semibold">Total Events</p>
          <p className="text-2xl font-bold text-gray-900">{summary?.totalEvents ?? 0}</p>
        </div>
        <div className="bg-white p-5 rounded-xl shadow border border-gray-200">
          <p className="text-sm text-gray-500 uppercase font-semibold">Log Size</p>
          <p className="text-2xl font-bold text-gray-900">
            {summary?.logSizeBytes ? `${(summary.logSizeBytes / 1024).toFixed(1)} KB` : '0 B'}
          </p>
        </div>
        <div className="bg-white p-5 rounded-xl shadow border border-gray-200">
          <p className="text-sm text-gray-500 uppercase font-semibold">Stream-counted</p>
          <p className="text-2xl font-bold text-indigo-600">Yes</p>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow border border-gray-200 mb-6">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-4">Event counts (streamed)</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {eventCards.map((card) => (
            <div key={card.label} className={`p-4 rounded-lg border ${card.box}`}>
              <p className={`text-xs uppercase font-semibold mb-1 ${card.title}`}>{card.label}</p>
              <p className={`text-xl font-bold ${card.count}`}>{card.value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow border border-gray-200">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-4">Export audit archive</h3>
        <p className="text-sm text-gray-600 mb-4">
          Streams the append-only log through gzip and downloads it as a{' '}
          <code className="font-mono text-xs bg-gray-100 px-1.5 rounded">batch_audit.log.gz</code> archive.
        </p>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="px-4 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50"
        >
          {exporting ? 'Streaming export...' : 'Download .gz'}
        </button>
      </div>
    </div>
  );
}
