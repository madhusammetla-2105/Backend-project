import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';

export const Audit = () => {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    fetchSummary();
  }, []);

  const fetchSummary = async () => {
    try {
      const data = await apiRequest('/api/batches/audit/summary');
      setSummary(data);
    } catch (err) {
      setError(err.message || 'Failed to load audit summary');
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL || ''}/api/batches/audit/export`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'batch_audit.log.gz';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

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
          <p className="text-2xl font-bold text-gray-900">{summary?.logSizeBytes ? (summary.logSizeBytes / 1024).toFixed(1) + ' KB' : '0 B'}</p>
        </div>
        <div className="bg-white p-5 rounded-xl shadow border border-gray-200">
          <p className="text-sm text-gray-500 uppercase font-semibold">Stream-counted</p>
          <p className="text-2xl font-bold text-indigo-600">Yes</p>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow border border-gray-200 mb-6">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-4">Event counts (streamed)</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200">
            <p className="text-xs text-amber-600 uppercase font-semibold mb-1">Quarantine events</p>
            <p className="text-xl font-bold text-amber-800">{summary?.counts.QUARANTINE_BATCH ?? 0}</p>
          </div>
          <div className="p-4 rounded-lg bg-red-50 border border-red-200">
            <p className="text-xs text-red-600 uppercase font-semibold mb-1">Blocked expired</p>
            <p className="text-xl font-bold text-red-800">{summary?.counts.BLOCKED_EXPIRED ?? 0}</p>
          </div>
          <div className="p-4 rounded-lg bg-orange-50 border border-orange-200">
            <p className="text-xs text-orange-600 uppercase font-semibold mb-1">Returns initiated</p>
            <p className="text-xl font-bold text-orange-800">{summary?.counts.RETURN_INITIATED ?? 0}</p>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow border border-gray-200">
        <h3 className="text-sm font-semibold text-gray-600 uppercase mb-4">Export audit archive</h3>
        <p className="text-sm text-gray-600 mb-4">Streams the append-only log through gzip and downloads it as a <code className="font-mono text-xs bg-gray-100 px-1.5 rounded">batch_audit.log.gz</code> archive.</p>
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
};
