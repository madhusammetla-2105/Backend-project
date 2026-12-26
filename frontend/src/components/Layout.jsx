import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';

/**
 * Authenticated shell: collapsible left sidebar + main content area.
 */
export function Layout() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-gray-50 relative">
      <Sidebar collapsed={collapsed} onToggle={setCollapsed} />
      <main
        className="transition-all duration-300 min-h-screen"
        style={{ paddingLeft: `${collapsed ? 64 : 260}px` }}
      >
        <div className="p-4 md:p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
