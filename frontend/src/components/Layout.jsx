import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { useAuth } from '../context/AuthContext';

/**
 * Authenticated shell: collapsible left sidebar + main content area.
 * Keys Outlet by user.id so switching accounts resets all page state.
 */
export function Layout() {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-gray-50 relative">
      <Sidebar collapsed={collapsed} onToggle={setCollapsed} />
      <main
        className="transition-all duration-300 min-h-screen"
        style={{ paddingLeft: `${collapsed ? 64 : 260}px` }}
      >
        <div className="p-4 md:p-6">
          <Outlet key={user?.id || 'anon'} />
        </div>
      </main>
    </div>
  );
}
