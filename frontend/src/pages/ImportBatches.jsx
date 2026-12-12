import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest, API_BASE } from '../api/index';

/**
 * Stock page: Import Excel (top) + Receive Batch (bottom) on one page.
 * Import Excel uploads .xlsx/.xls, preview validates rows (no DB write), then confirm imports.
 * Receive Batch manually creates a single batch record.
 */
export const ImportBatches = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  // ==================== Import Excel state ====================
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  const [importError, setImportError] = useState('');

  const accepted = '.xlsx,.xls';

  const handleFileChange = (e) => {
    setImportError('');
    setPreview(null);
    setDone(false);
    const f = e.target.files[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx') && !f.name.toLowerCase().endsWith('.xls')) {
      setImportError('Only Excel files (.xlsx, .xls) are accepted. Please re-upload a valid Excel file.');
      setFile(null);
      e.target.value = '';
      return;
    }
    setFile(f);
    uploadFile(f);
  };

  const uploadFile = async (f) => {
    try {
      const formData = new FormData();
      formData.append('file', f);
      const res = await fetch(`${API_BASE}/api/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Preview failed');
      setPreview(data);
    } catch (err) {
      setImportError(err.message || 'Failed to preview file. Please re-upload a valid Excel file.');
    }
  };

  const handleConfirm = async () => {
    if (!preview || !preview.validRows.length) return;
    setImportError(''); setConfirming(true);
    try {
      const data = await apiRequest('/api/import/confirm', {
        method: 'POST',
        body: JSON.stringify({ rows: preview.validRows }),
      });
      setDone(true);
      setConfirming(false);
      setTimeout(() => navigate('/dashboard', { replace: true }), 1500);
      return data;
    } catch (err) {
      setConfirming(false);
      setImportError(err.message || 'Import failed. Please try again.');
    }
  };

  const Reupload = () => (
    <button
      onClick={() => { setFile(null); setPreview(null); setImportError(''); document.getElementById('import-file-input').value = ''; }}
      className="px-4 py-2 rounded-md border border-indigo-200 text-indigo-700 font-medium hover:bg-indigo-50"
    >
      Re-upload file
    </button>
  );

  // ==================== Receive Batch state ====================
  const [form, setForm] = useState({
    itemName: '', category: 'medicine', batchNumber: '', supplier: '',
    shelfLocation: '', quantity: '', expiryDate: '',
  });
  const [receiveError, setReceiveError] = useState('');
  const [receiveSuccess, setReceiveSuccess] = useState('');
  const [receiveLoading, setReceiveLoading] = useState(false);
  const [warning, setWarning] = useState(null);

  const handleReceiveSubmit = async (e) => {
    e.preventDefault();
    setReceiveError(''); setReceiveSuccess(''); setWarning(null);
    setReceiveLoading(true);
    try {
      const data = await apiRequest('/api/batches', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          quantity: Number(form.quantity),
          expiryDate: form.expiryDate,
        }),
      });
      setReceiveSuccess(data.message || 'Batch received');
      if (data.outOfOrderWarning) setWarning(data.warning);
      setForm({ itemName: '', category: 'medicine', batchNumber: '', supplier: '', shelfLocation: '', quantity: '', expiryDate: '' });
    } catch (err) {
      setReceiveError(err.message || 'Failed to receive batch');
    } finally {
      setReceiveLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <nav className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Stock Management</h1>
          <p className="text-gray-600">Import batches from Excel or receive a single batch manually.</p>
        </div>
        <Link to="/dashboard" className="text-sm text-indigo-600 hover:text-indigo-800 font-medium">← Back to Dashboard</Link>
      </nav>

      {/* Import Excel section */}
      <section className="mb-8">
        <h2 className="text-sm font-semibold text-gray-600 uppercase mb-3">Import Excel</h2>

        {importError && <div className="mb-3 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{importError}</div>}

        {!preview && (
          <div className="max-w-xl bg-white p-5 rounded-xl shadow border border-gray-200">
            <label className="block text-sm font-medium text-gray-700 mb-2">Choose Excel file</label>
            <input
              id="import-file-input"
              type="file"
              accept={accepted}
              onChange={handleFileChange}
              className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
            />
            <p className="mt-2 text-xs text-gray-500">Only .xlsx / .xls. File must include required product columns (Product, Batch, Expiry MM/YY, No of Packs).</p>
          </div>
        )}

        {preview && !done && (
          <div className="max-w-4xl bg-white p-5 rounded-xl shadow border border-gray-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Preview</h3>
                <p className="text-xs text-gray-500">{preview.file ? preview.file.name : 'file'} • {preview.total} row(s) found • {preview.valid} valid • {preview.invalid} invalid</p>
              </div>
              <div className="flex gap-2">
                <Reupload />
                <button
                  disabled={!preview.valid || confirming}
                  onClick={handleConfirm}
                  className="px-4 py-2 rounded-md bg-indigo-600 text-white font-medium disabled:opacity-50 hover:bg-indigo-700 disabled:hover:bg-indigo-600"
                >
                  {confirming ? 'Importing...' : `Confirm Import (${preview.valid})`}
                </button>
              </div>
            </div>

            {preview.valid.length && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 border-b">Item</th>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 border-b">Batch #</th>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 border-b">Expiry</th>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 border-b">Qty</th>
                      <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 border-b">Category</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {preview.validRows.map((row, i) => (
                      <tr key={i} className="hover:bg-gray-50">
                        <td className="px-3 py-2 text-gray-900">{row.itemName}</td>
                        <td className="px-3 py-2 text-gray-700 font-mono">{row.batchNumber}</td>
                        <td className="px-3 py-2 text-gray-700">{row.expiryDate}</td>
                        <td className="px-3 py-2 text-gray-700">{row.quantity}</td>
                        <td className="px-3 py-2 text-gray-700 capitalize">{row.category}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.invalid.length && (
              <details className="border border-amber-100 rounded bg-amber-50">
                <summary className="px-3 py-2 text-xs font-semibold text-amber-800 list-none cursor-pointer flex justify-between">
                  {preview.invalid} invalid row(s) skipped
                  <span>▾</span>
                </summary>
                <ul className="py-2 space-y-1">
                  {preview.invalidRows.map((r) => (
                    <li key={r.row} className="px-3 py-1.5 text-xs text-amber-700 border-b border-amber-100 last:border-0">
                      Row {r.row}: {r.errors.join(', ')}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {done && (
          <div className="max-w-xl bg-green-50 p-6 rounded-xl border border-green-200 text-center">
            <p className="text-green-800 font-semibold text-lg">Import complete ✅</p>
            <p className="text-green-600 mt-1 text-sm">Batches created. Redirecting to dashboard...</p>
          </div>
        )}
      </section>

      {/* Receive Batch section */}
      <section>
        <h2 className="text-sm font-semibold text-gray-600 uppercase mb-3">Receive Batch</h2>
        <p className="text-gray-600 text-sm mb-4">Add new medicine / lab-kit stock manually.</p>

        {receiveError && <div className="mb-3 p-3 rounded bg-red-50 text-red-700 text-sm border border-red-100">{receiveError}</div>}
        {receiveSuccess && <div className="mb-3 p-3 rounded bg-green-50 text-green-700 text-sm border border-green-100">{receiveSuccess}</div>}
        {warning && (
          <div className="mb-3 p-3 rounded bg-amber-50 text-amber-700 text-sm border border-amber-100">
            ⚠️ {warning}
          </div>
        )}

        <div className="max-w-2xl bg-white p-6 rounded-xl shadow border border-gray-200">
          <form onSubmit={handleReceiveSubmit} className="space-y-4 grid grid-cols-1 md:grid-cols-2 gap-4">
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
                disabled={receiveLoading}
                className="flex-1 py-2.5 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50"
              >
                {receiveLoading ? 'Receiving...' : 'Receive Batch'}
              </button>
              <button
                type="button"
                onClick={() => setForm({ itemName: '', category: 'medicine', batchNumber: '', supplier: '', shelfLocation: '', quantity: '', expiryDate: '' })}
                className="flex-1 py-2.5 rounded-md border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
              >
                Clear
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
      </section>
    </div>
  );
};
