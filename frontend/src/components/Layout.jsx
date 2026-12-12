import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';

/**
 * Layout wrapper: push-drawer left sidebar + main content area.
 * When sidebar collapses, main content shifts left by reducing padding.
 * Sidebar auto-expands on hover when collapsed.
 * Used by all protected routes.
 */
export const Layout = () => {
  const [collapsed, setCollapsed] = useState(false);
  const sidebarWidth = collapsed ? 64 : 260;

  return (
    <div className="min-h-screen bg-gray-50 relative">
      <Sidebar collapsed={collapsed} onToggle={setCollapsed} />
      <main
        className="transition-all duration-300 min-h-screen"
        style={{ paddingLeft: `${sidebarWidth}px` }}
      >
        <div className="p-4 md:p-6"><Outlet /></div>
      </main>
    </div>
  );
};
