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
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768);

  return (
    <div className="min-h-screen bg-gray-50 relative">
      <Sidebar collapsed={collapsed} onToggle={setCollapsed} />
      <main id="main-content"
        className={`transition-all duration-300 min-h-screen pl-16 ${collapsed ? "md:pl-16" : "md:pl-[260px]"}`}
      >
        <div className="p-0 md:p-3 min-w-0">
          <Outlet key={user?.id || 'anon'} />
        </div>
      </main>
    </div>
  );
}
