import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  LayoutDashboard, Package, ShieldAlert, Upload, LogOut, ChevronLeft, ChevronRight, Users,
} from 'lucide-react';
import '../styles/tokens.css';

const SECTIONS = [
  { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['clerk', 'pharmacist', 'admin'], group: 'Overview' },
  { path: '/import', label: 'Import Batch', icon: Upload, roles: ['clerk', 'pharmacist', 'admin'], group: 'Stock' },
  { path: '/dispense', label: 'Dispense (FEFO)', icon: Package, roles: ['pharmacist'], group: 'Actions' },
  { path: '/audit', label: 'Audit', icon: ShieldAlert, roles: ['pharmacist', 'admin'], group: 'Reports' },
  { path: '/team', label: 'Team', icon: Users, roles: ['admin'], group: 'Administration' },
];

const GROUP_ORDER = ['Overview', 'Stock', 'Actions', 'Reports', 'Administration'];

export function Sidebar({ collapsed: propCollapsed, onToggle }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(propCollapsed ?? false);
  const wasCollapsedBeforeHover = useRef(false);

  useEffect(() => {
    if (propCollapsed !== undefined) setCollapsed(propCollapsed);
  }, [propCollapsed]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !collapsed) { setCollapsed(true); onToggle?.(true); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [collapsed, onToggle]);

  const sections = SECTIONS.filter((s) => s.roles.includes(user.role));
  const groups = GROUP_ORDER.filter((g) => sections.some((s) => s.group === g));

  function updateCollapsed(next, rememberHover = false) {
    setCollapsed(next);
    if (rememberHover) wasCollapsedBeforeHover.current = next;
    onToggle?.(next);
  }

  return (
    <>
      {!collapsed && (
        <div
          className="fixed inset-0 z-40 bg-black/20 transition-opacity duration-300 opacity-100 md:hidden"
          onClick={() => updateCollapsed(true, true)}
          aria-hidden="true"
        />
      )}

      <aside
        id="main-sidebar"
        aria-expanded={!collapsed}
        aria-controls="main-content"
        className={`fixed left-0 top-0 bottom-0 z-50 border-r border-gray-200 transition-all duration-300 ${
          collapsed ? 'w-16 hover:w-[260px]' : 'w-[260px]'
        } bg-white overflow-hidden`}
        onMouseEnter={() => {
          if (collapsed) {
            wasCollapsedBeforeHover.current = true;
            updateCollapsed(false);
          }
        }}
        onMouseLeave={() => {
          if (wasCollapsedBeforeHover.current) updateCollapsed(true);
        }}
      >
        <div className="flex items-center justify-between h-12 px-3 border-b border-gray-200">
          <span className={`font-bold text-navy text-sm tracking-tight ${collapsed ? 'opacity-0 transition-opacity' : 'opacity-100'}`}>
            BatchTracker
          </span>
          <button
            onClick={() => updateCollapsed(!collapsed, true)}
            aria-label={collapsed ? 'Open sidebar' : 'Close sidebar'}
            className="p-2 rounded-md hover:bg-gray-100 text-gray-600"
          >
            {collapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          </button>
        </div>

        {!collapsed && <p className="px-3 py-3 text-xs border-b border-gray-200 text-gray-600 truncate" title={user.pharmacyName}>{user.pharmacyName}</p>}
        <nav className="flex-1 overflow-y-auto" aria-label="Main navigation">
          <ul className="py-2 space-y-1" role="list">
            {groups.map((group) => (
              <React.Fragment key={group}>
                <li>
                  <p className={`px-3 py-2 text-[10px] uppercase font-semibold text-muted tracking-wider ${collapsed ? 'opacity-0 absolute w-full' : 'opacity-100 relative'}`}>
                    {group}
                  </p>
                </li>
                {sections.filter((s) => s.group === group).map((section) => {
                  const Icon = section.icon;
                  const isActive = pathname === section.path;
                  return (
                    <li key={section.path}>
                      <Link
                        aria-label={section.label}
                        to={section.path}
                        onClick={() => { if (!collapsed) updateCollapsed(true, true); }}
                        className={`flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition ${
                          isActive
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                        }`}
                      >
                        <Icon className="w-5 h-5 shrink-0" />
                        {!collapsed && <span className="label-overflow min-w-0 title">{section.label}</span>}
                      </Link>
                    </li>
                  );
                })}
              </React.Fragment>
            ))}
          </ul>
        </nav>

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
}
