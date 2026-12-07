import { useEffect, useState, type ReactNode } from 'react';
import {
  Building2,
  CalendarCheck,
  DoorOpen,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import type { User } from '../shared/types';

export type PublicSection = 'landing' | 'hotels' | 'hotel-detail' | 'book' | 'partner' | 'compliance' | 'auth';

export function PublicShell({
  currentUser,
  onNavigate,
  onOpenDashboard,
  children,
}: {
  currentUser: User | null;
  onNavigate: (view: PublicSection) => void;
  onOpenDashboard: () => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-[#14213D] focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="text-xl font-extrabold tracking-tight text-[#14213D] whitespace-nowrap shrink-0 cursor-pointer"
          >
            StayEase
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600" aria-label="Main navigation">
            <button
              type="button"
              onClick={() => onNavigate('hotels')}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Properties
            </button>
            <a
              href="#capabilities"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('landing');
                setTimeout(() => document.getElementById('capabilities')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Operations
            </a>
            <button
              type="button"
              onClick={() => onNavigate('compliance')}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              ISO Standards
            </button>
            <button
              type="button"
              onClick={() => onNavigate('partner')}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              List Property
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenDashboard() : onNavigate('auth'))}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              My Stays
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            {currentUser ? (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14213D] hover:bg-[#1E2F54] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('auth')}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>

      <footer className="bg-[#14213D] text-slate-300 border-t border-slate-800 mt-16">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="text-lg font-bold text-white">StayEase</div>
            <p className="text-xs text-slate-400 mt-1">
              Unified hotel discovery, reservations, property management, and housekeeping synchronization.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-400">
            <button type="button" onClick={() => onNavigate('hotels')} className="hover:text-white transition-colors cursor-pointer">
              Explore Hotels
            </button>
            <button type="button" onClick={() => onNavigate('compliance')} className="hover:text-white transition-colors cursor-pointer">
              ISO Compliance
            </button>
            <button type="button" onClick={() => onNavigate('partner')} className="hover:text-white transition-colors cursor-pointer">
              List Your Property
            </button>
            <button type="button" onClick={() => onNavigate('auth')} className="hover:text-white transition-colors cursor-pointer">
              Portal Sign In
            </button>
            <span>Copyright 2026 StayEase Hospitality</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export interface NavItem {
  id: string;
  label: string;
  icon: 'dashboard' | 'hotels' | 'users' | 'bookings' | 'room-types' | 'rooms' | 'guests' | 'housekeeping' | 'search' | 'profile' | 'history' | 'shield';
}

function renderIcon(icon: NavItem['icon']) {
  const cls = 'w-4 h-4 shrink-0';
  switch (icon) {
    case 'dashboard':
      return <LayoutDashboard className={cls} />;
    case 'hotels':
      return <Building2 className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'bookings':
      return <CalendarCheck className={cls} />;
    case 'room-types':
      return <Tag className={cls} />;
    case 'rooms':
      return <DoorOpen className={cls} />;
    case 'guests':
      return <Users className={cls} />;
    case 'housekeeping':
      return <Sparkles className={cls} />;
    case 'search':
      return <Search className={cls} />;
    case 'profile':
      return <UserCircle className={cls} />;
    case 'history':
      return <CalendarCheck className={cls} />;
    case 'shield':
      return <ShieldCheck className={cls} />;
  }
}

export function DashboardShell({
  user,
  navItems,
  activeTab,
  onSelectTab,
  onViewPublic,
  onSignOut,
  heading,
  children,
}: {
  user: User;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onViewPublic: () => void;
  onSignOut: () => void;
  heading: string;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const sidebarContent = (
    <div className="flex flex-col h-full p-4">
      <div className="flex items-center justify-between px-2 py-2 mb-4">
        <button
          type="button"
          onClick={onViewPublic}
          className="text-xl font-extrabold text-white tracking-tight cursor-pointer"
        >
          StayEase
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden text-slate-300 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-3 py-3 mb-5 border border-slate-700/80 rounded-xl bg-slate-900/40">
        <div className="text-xs font-medium text-teal-300">
          {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Workspace
        </div>
        <div className="text-sm font-semibold text-white truncate mt-0.5">{user.full_name}</div>
        {user.hotel_name && (
          <div className="text-xs text-slate-400 truncate mt-0.5">{user.hotel_name}</div>
        )}
      </div>

      <nav className="flex-1 flex flex-col gap-1" aria-label="Workspace navigation">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                onSelectTab(item.id);
                setMobileOpen(false);
              }}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {renderIcon(item.icon)}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="pt-4 mt-4 border-t border-slate-800 flex flex-col gap-2">
        <button
          type="button"
          onClick={onViewPublic}
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <Globe className="w-4 h-4" />
          <span>Public Website</span>
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-amber-300 border border-amber-400/30 hover:bg-amber-400/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F1F5F9] text-slate-900">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-[#14213D] focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Skip to workspace content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 bg-[#14213D] shrink-0 sticky top-0 h-screen overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation menu"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div className="w-64 bg-[#14213D] h-full shadow-2xl overflow-y-auto">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation menu overlay"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold text-slate-900 truncate">{heading}</h1>
          </div>
          <div className="text-xs text-slate-600 hidden sm:block truncate">{user.email}</div>
        </header>

        <main id="workspace-main" tabIndex={-1} className="p-6 max-w-7xl w-full mx-auto flex-1 outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
