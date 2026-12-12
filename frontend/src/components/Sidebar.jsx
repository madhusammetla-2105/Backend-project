import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  LayoutDashboard, Package, ShieldAlert, Upload, LogOut, ChevronLeft, ChevronRight,
} from 'lucide-react';
import '../styles/tokens.css';

const SECTIONS = [
  { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['clerk', 'pharmacist', 'admin'], group: 'Overview' },
  { path: '/import', label: 'Import Batch', icon: Upload, roles: ['clerk', 'pharmacist', 'admin'], group: 'Stock' },
  { path: '/dispense', label: 'Dispense (FEFO)', icon: Package, roles: ['pharmacist', 'admin'], group: 'Actions' },
  { path: '/audit', label: 'Audit', icon: ShieldAlert, roles: ['pharmacist', 'admin'], group: 'Reports' },
];

const GROUP_ORDER = ['Overview', 'Stock', 'Actions', 'Reports'];

export const Sidebar = ({ collapsed: propCollapsed, onToggle }) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(propCollapsed ?? false);
  const sidebarRef = useRef(null);
  const wasCollapsedBeforeHover = useRef(false);

  // Sync prop-driven collapsed state
  useEffect(() => {
    if (propCollapsed !== undefined) setCollapsed(propCollapsed);
  }, [propCollapsed]);

  const sections = SECTIONS.filter((s) => s.roles.includes(user.role));
  const active = sections.find((s) => s.path === location.pathname);

  const groups = GROUP_ORDER.filter((g) => sections.some((s) => s.group === g));

  const handleKeydown = (e) => {
    if (e.key === 'Escape' && !collapsed) {
      setCollapsed(true);
    }
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeydown);
    return () => document.removeEventListener('keydown', handleKeydown);
  }, [collapsed]);

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    wasCollapsedBeforeHover.current = next;
    if (onToggle) onToggle(next);
    if (sidebarRef.current) {
      sidebarRef.current.setAttribute('aria-expanded', String(next));
    }
  };

  // When collapsed and user hovers, temporarily expand
  const handleMouseEnter = () => {
    if (collapsed) {
      wasCollapsedBeforeHover.current = true;
      setCollapsed(false);
      if (onToggle) onToggle(false);
    }
  };

  // When mouse leaves, re-collapse only if it was collapsed before hover
  const handleMouseLeave = () => {
    if (wasCollapsedBeforeHover.current) {
      setCollapsed(true);
      if (onToggle) onToggle(true);
    }
  };

  return (
    <>
      {/* Backdrop — appears only when drawer is open and expanded (mobile) */}
      {!collapsed && (
        <div
          className="fixed inset-0 z-40 bg-black/20 transition-opacity duration-300 opacity-100 md:hidden"
          onClick={toggleSidebar}
          aria-hidden="true"
        />
      )}

      <aside
        ref={sidebarRef}
        id="main-sidebar"
        aria-expanded={!collapsed}
        aria-controls="main-content"
        className={`fixed left-0 top-0 bottom-0 z-50 border-r border-gray-200 transition-all duration-300 ${
          collapsed ? 'w-16 hover:w-[260px]' : 'w-[260px]'
        } bg-white overflow-hidden`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* Header */}
        <div className="flex items-center justify-between h-12 px-3 border-b border-gray-200">
          <span className={`font-bold text-navy text-sm tracking-tight ${collapsed ? 'opacity-0 transition-opacity' : 'opacity-100'}`}>
            BatchTracker
          </span>
          <button
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Open sidebar' : 'Close sidebar'}
            className="p-2 rounded-md hover:bg-gray-100 text-gray-600"
          >
            {collapsed ? (
              <ChevronRight className="w-5 h-5" />
            ) : (
              <ChevronLeft className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto" aria-label="Main navigation">
          <ul className="py-2 space-y-1" role="list">
            {groups.map((group) => {
              const groupSections = sections.filter((s) => s.group === group);
              return (
                <React.Fragment key={`group-${group}`}>
                <li key={`group-header-${group}`}>
                  <p className={`px-3 py-2 text-[10px] uppercase font-semibold text-muted tracking-wider ${collapsed ? 'opacity-0 absolute w-full' : 'opacity-100 relative'}`}>
                    {group}
                  </p>
                </li>
                {groupSections.map((section) => {
                  const Icon = section.icon;
                  const isActive = active?.path === section.path;
                  return (
                    <li key={`section-${section.path}`}>
                        <Link
                          to={section.path}
                          onClick={() => { navigate(section.path); if (!collapsed) toggleSidebar(); }}
                          className={`flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition ${
                            isActive
                              ? 'bg-indigo-50 text-indigo-700'
                              : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                          }`}
                        >
                          <Icon className="w-5 h-5 shrink-0" />
                          {!collapsed && (
                            <span className="label-overflow min-w-0 title">{section.label}</span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </ul>
        </nav>

        {/* Sign out */}
        <div className="p-3 border-t border-gray-200">
          <button
            onClick={logout}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition text-red-600 hover:bg-red-50 ${
              collapsed ? 'justify-center opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <LogOut className="w-5 h-5 shrink-0" />
            {!collapsed && <span className="label-overflow min-w-0 title">Sign out</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
