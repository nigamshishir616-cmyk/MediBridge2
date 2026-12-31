import React from 'react';
import { Building2, ClipboardList, Pill, ScanLine, ShieldCheck } from 'lucide-react';
import type { AppView } from '../types';

interface MobileNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  pendingCount: number;
}

const ITEMS: {
  id: AppView;
  label: string;
  activeColor: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'browse', label: 'Browse', activeColor: 'text-[#0E5A49]', icon: Pill },
  { id: 'donate', label: 'Scan/Donate', activeColor: 'text-[#1D4ED8]', icon: ScanLine },
  { id: 'requests', label: 'Requests', activeColor: 'text-[#B45309]', icon: ClipboardList },
  { id: 'partners', label: 'Partners', activeColor: 'text-[#0E7490]', icon: Building2 },
  { id: 'policy', label: 'Safety', activeColor: 'text-[#6D28D9]', icon: ShieldCheck },
];

export const MobileNav: React.FC<MobileNavProps> = ({ activeView, onNavigate, pendingCount }) => {
  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E3ECE8]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      aria-label="Mobile navigation"
    >
      <div className="grid grid-cols-5 h-14">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                isActive ? item.activeColor : 'text-[#52606D]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span className="leading-none whitespace-nowrap">
                {item.label}
                {item.id === 'requests' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
