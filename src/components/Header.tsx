import React from 'react';
import type { User } from 'firebase/auth';
import { Box, Building2, ClipboardList, LogOut, ScanLine, ShieldCheck } from 'lucide-react';
import type { AppView } from '../types';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  pendingCount: number;
}

interface NavItemConfig {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  inactiveClass: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'browse',
    label: 'Browse',
    icon: Box,
    activeClass: 'bg-[#0E5A49] text-white border border-[#0E5A49] shadow-xs',
    inactiveClass: 'bg-[#EEF6F3] text-[#0E5A49] border border-[#CFE5DC] hover:bg-[#E1F0EA]',
  },
  {
    id: 'donate',
    label: 'Scan/Donate',
    icon: ScanLine,
    activeClass: 'bg-[#1D4ED8] text-white border border-[#1D4ED8] shadow-xs',
    inactiveClass: 'bg-[#EFF5FF] text-[#1D4ED8] border border-[#C7DCFD] hover:bg-[#E3EEFF]',
  },
  {
    id: 'requests',
    label: 'Requests',
    icon: ClipboardList,
    activeClass: 'bg-[#B45309] text-white border border-[#B45309] shadow-xs',
    inactiveClass: 'bg-[#FFF8EB] text-[#B45309] border border-[#FCE1A6] hover:bg-[#FEF0D4]',
  },
  {
    id: 'partners',
    label: 'Partners',
    icon: Building2,
    activeClass: 'bg-[#0E7490] text-white border border-[#0E7490] shadow-xs',
    inactiveClass: 'bg-[#ECFAFC] text-[#0E7490] border border-[#B3EBF2] hover:bg-[#DCF5F9]',
  },
  {
    id: 'policy',
    label: 'Safety',
    icon: ShieldCheck,
    activeClass: 'bg-[#6D28D9] text-white border border-[#6D28D9] shadow-xs',
    inactiveClass: 'bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] hover:bg-[#ECE8FF]',
  },
];

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onNavigate,
  user,
  onSignIn,
  onSignOut,
  pendingCount,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white/96 backdrop-blur-md border-b border-[#E3ECE8]">
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 lg:px-8 h-[76px] flex items-center justify-between gap-2.5 sm:gap-4">
        {/* Brand Mark + Serif Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('browse')}
          className="flex items-center gap-2.5 group whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-[#0E5A49] flex items-center justify-center shadow-xs shrink-0">
            <svg viewBox="0 0 24 24" className="w-5.5 h-5.5" aria-hidden="true">
              <rect x="10.25" y="4" width="3.5" height="11" rx="0.9" fill="#FFFFFF" />
              <rect x="6.5" y="7.75" width="11" height="3.5" rx="0.9" fill="#FFFFFF" />
              <rect x="5" y="17.5" width="14" height="2" rx="1" fill="#A7E3D5" />
            </svg>
          </span>
          <span className="font-serif text-[21px] sm:text-[23px] lg:text-[25px] font-semibold tracking-tight text-[#0F1B24] group-hover:text-[#0E5A49] transition-colors">
            MediBridge
          </span>
        </button>

        {/* Single-Row Colorful One-Tap Tabs (Tablet & Desktop) */}
        <nav className="hidden md:flex items-center gap-2 lg:gap-2.5 overflow-x-auto py-1" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 lg:px-4.5 py-2.5 rounded-xl text-[13px] lg:text-[15px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? item.activeClass : item.inactiveClass
                }`}
              >
                <Icon className="w-4 h-4 lg:w-[18px] lg:h-[18px] shrink-0" />
                <span>
                  {item.label}
                  {item.id === 'requests' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right Action */}
        <div className="flex items-center gap-2 lg:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeView === 'donate') {
                const el = document.getElementById('ocr-scanner-card');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              } else {
                onNavigate('donate');
                window.setTimeout(() => {
                  const el = document.getElementById('ocr-scanner-card');
                  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 120);
              }
            }}
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 lg:px-4.5 py-2.5 rounded-xl bg-[#0F1B24] text-white text-[13px] lg:text-[14px] font-semibold hover:bg-[#1E2E3B] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <ScanLine className="w-4 h-4 lg:w-[18px] lg:h-[18px] shrink-0" />
            Scan
          </button>
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Sign out (${user.email || user.displayName || 'Account'})`}
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-xl border border-[#CFE5DC] bg-[#EEF6F3] text-[13px] lg:text-[14px] font-semibold text-[#0E5A49] hover:bg-[#0E5A49] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[96px] truncate">{user.displayName?.split(' ')[0] || 'Account'}</span>
              <LogOut className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 sm:px-5 lg:px-6 py-2.5 rounded-xl bg-[#0E5A49] text-white text-[13px] lg:text-[14px] font-semibold hover:bg-[#0B4639] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {/* Mobile One-Tap Colorful Tab Strip */}
      <nav
        className="md:hidden border-t border-[#EDF2EF] bg-white/95 px-3 py-2.5 overflow-x-auto"
        aria-label="Top navigation tabs"
      >
        <div className="flex items-center gap-2 min-w-max">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={`mob-${item.id}`}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? item.activeClass : item.inactiveClass
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>
                  {item.label}
                  {item.id === 'requests' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
};
