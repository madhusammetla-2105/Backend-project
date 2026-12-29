import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/index';

const ROLES = ['clerk', 'pharmacist'];
const labelFor = (role) => ({ clerk: 'Clerk', pharmacist: 'Pharmacist', admin: 'Admin' }[role] || role);
const idOf = (member) => member.id || member._id;
const control = 'px-3 py-2 rounded-md border border-gray-300 focus:ring-indigo-500 focus:border-indigo-500 w-full';
const primary = 'px-4 py-2 rounded-md bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50';

export function Team() {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);

  const pending = members.filter((member) => member.status === 'pending');
  const active = members.filter((member) => !member.status || member.status === 'active');

  async function loadMembers() {
    setLoading(true);
    try {
      const data = await apiRequest('/api/users');
      setMembers(data.users || []);
    } catch (err) {
      setError(err.message || 'Unable to load team');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadMembers(); }, []);

  async function withAction(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(err.message || 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  async function copyPharmacyId() {
    try {
      await navigator.clipboard.writeText(String(user.pharmacyId));
      setNotice('Pharmacy ID copied.');
    } catch {
      setNotice('Select and copy the pharmacy ID manually.');
    }
  }

  function reviewRequest(member, action) {
    const description = action === 'approve'
      ? `Approve ${member.name} (${member.email}) as ${labelFor(member.role)}? Verify their identity and requested role first.${member.role === 'admin' ? ' This gives them full administrator access to this pharmacy.' : ' They will gain access to shared inventory.'}`
      : `Reject the membership request from ${member.name} (${member.email})?`;
    if (!window.confirm(description)) return;
    return withAction(async () => {
      await apiRequest(`/api/users/${encodeURIComponent(idOf(member))}/${action}`, { method: 'POST' });
      setNotice(action === 'approve' ? 'Membership approved. The member can now sign in.' : 'Membership request rejected.');
      await loadMembers();
    });
  }

  function saveMember(e) {
    e.preventDefault();
    if (!editing) return;
    return withAction(async () => {
      await apiRequest(`/api/users/${encodeURIComponent(editing.id)}`, {
        method: 'PUT', body: JSON.stringify({ name: editing.name.trim(), role: editing.role }),
      });
      setNotice('Team member updated.');
      setEditing(null);
      await loadMembers();
    });
  }

  function removeMember(member) {
    if (!window.confirm(`Remove ${member.name} from this pharmacy? They will lose access to its inventory.`)) return;
    return withAction(async () => {
      await apiRequest(`/api/users/${encodeURIComponent(idOf(member))}`, { method: 'DELETE' });
      if (editing?.id === idOf(member)) setEditing(null);
      setNotice('Team member removed.');
      await loadMembers();
    });
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <h1 className="text-2xl font-bold text-gray-900">Pharmacy team</h1>
      <p className="text-gray-600 mb-6">{user.pharmacyName} · Members share this pharmacy's inventory.</p>
      {error && <p role="alert" className="mb-4 p-3 rounded bg-red-50 text-red-700 text-sm">{error}</p>}
      {notice && <p role="status" className="mb-4 p-3 rounded bg-green-50 text-green-800 text-sm">{notice}</p>}

      <section className="bg-white p-5 rounded-xl shadow border border-gray-200 max-w-2xl mb-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">Share your pharmacy ID</h2>
        <p className="text-sm text-gray-600 mb-4">Team members can register using this ID. The ID itself grants no access: each request requires your approval.</p>
        <label className="text-sm font-medium text-gray-700" htmlFor="team-pharmacy-id">Pharmacy ID</label>
        <div className="flex flex-wrap gap-2 mt-1">
          <input id="team-pharmacy-id" className={`${control} font-mono text-sm flex-1 min-w-[200px]`} value={String(user.pharmacyId)} readOnly onFocus={(e) => e.target.select()} />
          <button type="button" className={primary} onClick={copyPharmacyId}>Copy ID</button>
        </div>
      </section>

      <section className="bg-white rounded-xl shadow border border-gray-200 overflow-x-auto mb-6">
        <div className="flex justify-between items-center p-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Pending membership requests</h2>
            <p className="text-xs text-gray-600 mt-1">Verify each person's identity and role before approving.</p>
          </div>
          <button disabled={loading || busy} onClick={loadMembers} className="text-indigo-600 text-sm disabled:opacity-50">Refresh</button>
        </div>
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-sm font-semibold text-gray-600">
            <tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Requested role</th><th className="px-4 py-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-200 text-sm">
            {loading ? <tr><td colSpan={4} className="p-6 text-center text-gray-500">Loading requests…</td></tr> :
              pending.length === 0 ? <tr><td colSpan={4} className="p-6 text-center text-gray-500">No pending membership requests.</td></tr> :
                pending.map((member) => (
                  <tr key={idOf(member)}>
                    <td className="px-4 py-3 text-gray-900">{member.name}</td>
                    <td className="px-4 py-3 text-gray-700 break-all">{member.email}</td>
                    <td className="px-4 py-3">
                      <span className={member.role === 'admin' ? 'font-semibold text-amber-700' : 'text-gray-700'}>{labelFor(member.role)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-3">
                        <button onClick={() => reviewRequest(member, 'approve')} disabled={busy} className="text-indigo-600 font-medium disabled:opacity-50">Approve</button>
                        <button onClick={() => reviewRequest(member, 'reject')} disabled={busy} className="text-red-600 font-medium disabled:opacity-50">Reject</button>
                      </div>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
      </section>

      {editing && (
        <section className="bg-white p-5 rounded-xl shadow border border-gray-200 max-w-2xl mb-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Edit staff member</h2>
          <form onSubmit={saveMember} className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-gray-700" htmlFor="edit-name">Name</label>
              <input id="edit-name" className={control} required minLength={2} maxLength={100} value={editing.name}
                onChange={(e) => setEditing((prev) => ({ ...prev, name: e.target.value }))} />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700" htmlFor="edit-role">Role</label>
              <select id="edit-role" className={control} value={editing.role} onChange={(e) => setEditing((prev) => ({ ...prev, role: e.target.value }))}>
                {ROLES.map((role) => <option key={role} value={role}>{labelFor(role)}</option>)}
              </select>
            </div>
            <button type="submit" className={primary} disabled={busy}>Save changes</button>
            <button type="button" className="px-4 py-2 border border-gray-300 rounded-md" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
          </form>
          <p className="text-xs text-gray-500 mt-3">Role changes may require the staff member to sign in again.</p>
        </section>
      )}

      <section className="bg-white rounded-xl shadow border border-gray-200 overflow-x-auto">
        <div className="flex justify-between items-center p-4 border-b border-gray-200">
          <h2 className="text-lg font-semibold text-gray-900">Members</h2>
        </div>
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-sm font-semibold text-gray-600">
            <tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-200 text-sm">
            {loading ? <tr><td colSpan={4} className="p-6 text-center text-gray-500">Loading team…</td></tr> :
              active.length === 0 ? <tr><td colSpan={4} className="p-6 text-center text-gray-500">No team members found.</td></tr> :
                active.map((member) => {
                  const self = String(idOf(member)) === String(user.id);
                  const canEdit = !self && ROLES.includes(member.role);
                  return (
                    <tr key={idOf(member)}>
                      <td className="px-4 py-3 text-gray-900">{member.name}{self && ' (you)'}</td>
                      <td className="px-4 py-3 text-gray-700 break-all">{member.email}</td>
                      <td className="px-4 py-3 capitalize text-gray-700">{labelFor(member.role)}</td>
                      <td className="px-4 py-3">
                        {canEdit ? <div className="flex gap-3">
                          <button onClick={() => setEditing({ id: idOf(member), name: member.name, role: member.role })} disabled={busy} className="text-indigo-600 disabled:opacity-50">Edit</button>
                          <button onClick={() => removeMember(member)} disabled={busy} className="text-red-600 disabled:opacity-50">Remove</button>
                        </div> : <span className="text-gray-500">—</span>}
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
