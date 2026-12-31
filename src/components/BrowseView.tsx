import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Box,
  Building2,
  Calendar,
  ClipboardList,
  Clock,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  ScanLine,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { MEDICINE_CATEGORIES, type AppView, type MedicineCategory, type MedicineListing } from '../types';
import {
  formatExpiryLabel,
  getDaysUntilExpiry,
  getMonthsUntilExpiry,
  getShelfLifeTier,
  sortListingsFEFO,
} from '../utils/medicine';
import { PWAInstallButton } from './PWAInstallButton';

interface BrowseViewProps {
  listings: MedicineListing[];
  loading: boolean;
  isShowingSample: boolean;
  onSelectListing: (listing: MedicineListing) => void;
  onGoDonate: () => void;
  onNavigate: (view: AppView) => void;
}

type ShelfFilter = 'all' | 'fefo' | 'long' | 'flagged';
type SortOption = 'fefo' | 'latest' | 'qty';

const CATEGORY_PILL_STYLE: Record<MedicineCategory, { active: string; inactive: string }> = {
  Antibiotics: {
    active: 'bg-[#0E5A49] text-white border-[#0E5A49]',
    inactive: 'bg-[#EEF8F4] text-[#0E5A49] border-[#CBE5DA] hover:bg-[#DFF2EA]',
  },
  Diabetes: {
    active: 'bg-[#1D4ED8] text-white border-[#1D4ED8]',
    inactive: 'bg-[#EFF5FF] text-[#1D4ED8] border-[#C7DCFD] hover:bg-[#E1ECFF]',
  },
  'Chronic Care': {
    active: 'bg-[#6D28D9] text-white border-[#6D28D9]',
    inactive: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE] hover:bg-[#EAE5FF]',
  },
  Respiratory: {
    active: 'bg-[#0E7490] text-white border-[#0E7490]',
    inactive: 'bg-[#ECFAFC] text-[#0E7490] border-[#B3EBF2] hover:bg-[#DAF4F8]',
  },
  'Pain & Fever': {
    active: 'bg-[#B91C1C] text-white border-[#B91C1C]',
    inactive: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] hover:bg-[#FDE5E5]',
  },
  'IV & Hydration': {
    active: 'bg-[#3730A3] text-white border-[#3730A3]',
    inactive: 'bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE] hover:bg-[#E0E7FF]',
  },
  'Vitamins & Recovery': {
    active: 'bg-[#B45309] text-white border-[#B45309]',
    inactive: 'bg-[#FFF8EB] text-[#B45309] border-[#FCE1A6] hover:bg-[#FDEFD1]',
  },
};

const DISPLAY_CATEGORIES: MedicineCategory[] = [
  'Antibiotics',
  'Diabetes',
  'Chronic Care',
  'Respiratory',
  'Pain & Fever',
  'IV & Hydration',
  'Vitamins & Recovery',
];

export const BrowseView: React.FC<BrowseViewProps> = ({
  listings,
  loading,
  isShowingSample,
  onSelectListing,
  onGoDonate,
  onNavigate,
}) => {
  const [search, setSearch] = useState('');
  const [shelfFilter, setShelfFilter] = useState<ShelfFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<MedicineCategory | 'All'>('All');
  const [sortBy, setSortBy] = useState<SortOption>('fefo');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');

  const fefoSorted = useMemo(() => sortListingsFEFO(listings), [listings]);

  const metrics = useMemo(() => {
    const active = fefoSorted.filter((l) => l.status === 'Available' && l.quantityAvailable > 0);
    const totalUnits = active.reduce((acc, l) => acc + l.quantityAvailable, 0);
    const fefoCount = active.filter((l) => getShelfLifeTier(l.expiryDate) === 'fefo').length;
    const longCount = active.filter((l) => getShelfLifeTier(l.expiryDate) === 'long').length;
    const flaggedCount = active.filter(
      (l) => l.anomalyLevel === 'flagged' || l.anomalyLevel === 'watch'
    ).length;
    return { activeLots: active.length, totalUnits, fefoCount, longCount, flaggedCount };
  }, [fefoSorted]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = fefoSorted.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      const tier = getShelfLifeTier(item.expiryDate);
      if (shelfFilter === 'fefo' && tier !== 'fefo') return false;
      if (shelfFilter === 'long' && tier !== 'long') return false;
      if (shelfFilter === 'flagged' && item.anomalyLevel !== 'flagged' && item.anomalyLevel !== 'watch') {
        return false;
      }

      if (!q) return true;
      const haystack = [
        item.name,
        item.genericName,
        item.salts || '',
        item.originalIllness,
        item.lotNumber,
        item.city,
        item.manufacturer,
        item.category,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortBy === 'latest') {
      return [...list].sort((a, b) => b.expiryTimestampMs - a.expiryTimestampMs);
    }
    if (sortBy === 'qty') {
      return [...list].sort((a, b) => b.quantityAvailable - a.quantityAvailable);
    }
    return list;
  }, [fefoSorted, search, shelfFilter, categoryFilter, sortBy]);

  const scrollToQueue = () => {
    const el = document.getElementById('fefo-queue');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const orderedCategories = MEDICINE_CATEGORIES.length > 0 ? DISPLAY_CATEGORIES : MEDICINE_CATEGORIES;

  return (
    <div className="space-y-0">
      {/* Mint-Tinted Hero */}
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 sm:pt-12 pb-12 bg-gradient-to-b from-[#EAF7F4] via-[#F2FAF8] to-[#F7F8F9] border-b border-[#E3ECE8]">
        <div className="max-w-7xl mx-auto space-y-8">
          <div className="max-w-3xl space-y-5">
            <p className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-[#0E5A49]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Everybody Gets It Free · AI OCR Verified · 6+ Mo Validity</span>
            </p>
            <h1
              className="font-serif text-[2.45rem] sm:text-5xl lg:text-[3.5rem] font-semibold leading-[1.08] tracking-tight text-[#0F1B24]"
              style={{ textWrap: 'balance' }}
            >
              Redirect unused bulk medicine
              <br className="hidden sm:inline" /> to those who need them—free.
            </h1>
            <p className="text-base sm:text-[1.0625rem] text-[#52606D] leading-relaxed max-w-2xl">
              MediBridge connects generous donors with hospitals, ambulances, clinics, and patients in need.{' '}
              <span className="font-semibold text-[#0E5A49]">Everybody gets it 100% free of charge</span> — never sold, never priced — dispensed in First Expire First Out (FEFO) order with physical pickup or courier dispatch.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={scrollToQueue}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#0E5A49] text-white text-sm font-semibold hover:bg-[#0B4639] transition-colors shadow-xs whitespace-nowrap cursor-pointer"
              >
                Browse FEFO Queue
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onGoDonate}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white border border-[#D4DCE2] text-[#0F1B24] text-sm font-semibold hover:border-[#0E5A49] hover:text-[#0E5A49] transition-colors whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                Scan Box with OCR
              </button>
              <PWAInstallButton />
            </div>
          </div>

          {/* Hero Photo Banner + Feature Strip */}
          <div className="rounded-3xl overflow-hidden bg-white border border-[#DCE7E3] shadow-sm">
            <img
              src="/hero-pharmacy.jpg"
              alt="Organized factory-sealed medicine boxes and blister packs on a bright community pharmacy counter"
              className="w-full h-56 sm:h-80 lg:h-[360px] object-cover object-center block"
            />
            <div className="px-5 sm:px-6 py-3.5 bg-white border-t border-[#E3ECE8] flex flex-wrap items-center gap-x-7 gap-y-2 text-xs sm:text-sm font-medium text-[#1E293B]">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0E5A49] shrink-0" />
                Factory-sealed lots
              </span>
              <span className="inline-flex items-center gap-2">
                <ScanLine className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                Box &amp; Rx OCR
              </span>
              <span className="inline-flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#B45309] shrink-0" />
                FEFO dispatch order
              </span>
              <span className="inline-flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0E7490] shrink-0" />
                Hospital, ambulance &amp; courier pickup
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 space-y-10">
        {/* 2x2 Quick Action Cards */}
        <section className="grid sm:grid-cols-2 gap-4 sm:gap-5">
          <button
            type="button"
            onClick={scrollToQueue}
            className="text-left rounded-3xl bg-[#F1FAF7] border border-[#CFE5DC] hover:border-[#0E5A49] p-6 transition-colors flex flex-col justify-between gap-6 cursor-pointer group"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="w-11 h-11 rounded-2xl bg-[#0E5A49] text-white flex items-center justify-center shadow-xs">
                <Box className="w-5 h-5" />
              </span>
              <ArrowUpRight className="w-5 h-5 text-[#0E5A49] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#0E5A49]">FEFO Queue</h2>
              <p className="text-sm text-[#4B635C] mt-1">{metrics.activeLots} active lots ready</p>
            </div>
          </button>

          <button
            type="button"
            onClick={onGoDonate}
            className="text-left rounded-3xl bg-[#1D4ED8] border border-[#1D4ED8] hover:bg-[#1E40AF] p-6 transition-colors flex flex-col justify-between gap-6 cursor-pointer group shadow-sm"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="w-11 h-11 rounded-2xl bg-white/18 text-white flex items-center justify-center">
                <ScanLine className="w-5 h-5" />
              </span>
              <ArrowUpRight className="w-5 h-5 text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-white">Scan &amp; Donate</h2>
              <p className="text-sm text-blue-100 mt-1">AI OCR · Photo or PDF</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('requests')}
            className="text-left rounded-3xl bg-[#FFF8EB] border border-[#FCE1A6] hover:border-[#D97706] p-6 transition-colors flex flex-col justify-between gap-6 cursor-pointer group"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="w-11 h-11 rounded-2xl bg-[#D97706] text-white flex items-center justify-center shadow-xs">
                <ClipboardList className="w-5 h-5" />
              </span>
              <ArrowUpRight className="w-5 h-5 text-[#B45309] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#78350F]">Requests &amp; Lots</h2>
              <p className="text-sm text-[#92400E] mt-1">Rx checks &amp; handoffs</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('policy')}
            className="text-left rounded-3xl bg-[#F6F3FF] border border-[#DDD6FE] hover:border-[#7C3AED] p-6 transition-colors flex flex-col justify-between gap-6 cursor-pointer group"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="w-11 h-11 rounded-2xl bg-[#7C3AED] text-white flex items-center justify-center shadow-xs">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <ArrowUpRight className="w-5 h-5 text-[#6D28D9] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#4C1D95]">Safety Rules</h2>
              <p className="text-sm text-[#5B21B6] mt-1">6+ mo validity &amp; FEFO</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('partners')}
            className="sm:col-span-2 text-left rounded-3xl bg-[#ECFAFC] border border-[#B3EBF2] hover:border-[#0E7490] px-6 py-5 transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-[#0E7490] text-white flex items-center justify-center shadow-xs shrink-0">
                <Building2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h2 className="font-serif text-2xl font-semibold text-[#0C4A6E]">Community Partners</h2>
                <p className="text-sm text-[#0E7490]">Hospitals, ambulance pickup hubs &amp; verified pharmacy counters</p>
              </div>
            </div>
            <ArrowUpRight className="w-5 h-5 text-[#0E7490] shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
          </button>
        </section>

        {/* 2x2 Stat Cards */}
        <section className="grid sm:grid-cols-2 gap-4 sm:gap-5 border-t border-[#E3ECE8] pt-8">
          <button
            type="button"
            onClick={() => {
              setShelfFilter('all');
              setSortBy('fefo');
              scrollToQueue();
            }}
            className="text-left rounded-2xl bg-white border border-[#E2E7EB] hover:border-[#0E5A49] p-6 transition-colors cursor-pointer space-y-2"
          >
            <p className="font-mono text-4xl font-semibold tabular-nums text-[#0F1B24]">{metrics.activeLots}</p>
            <p className="text-sm text-[#52606D]">Active donation lots</p>
            <p className="text-xs font-semibold text-[#0E5A49] pt-1">View all FEFO →</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setShelfFilter('all');
              setSortBy('qty');
              scrollToQueue();
            }}
            className="text-left rounded-2xl bg-white border border-[#E2E7EB] hover:border-[#0E5A49] p-6 transition-colors cursor-pointer space-y-2"
          >
            <p className="font-mono text-4xl font-semibold tabular-nums text-[#0F1B24]">
              {metrics.totalUnits.toLocaleString()}
            </p>
            <p className="text-sm text-[#52606D]">Unused sealed units ready</p>
            <p className="text-xs font-semibold text-[#52606D] pt-1">Sort largest first →</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setShelfFilter('fefo');
              setSortBy('fefo');
              scrollToQueue();
            }}
            className="text-left rounded-2xl bg-white border border-[#E2E7EB] hover:border-[#B45309] p-6 transition-colors cursor-pointer space-y-2"
          >
            <p className="font-mono text-4xl font-semibold tabular-nums text-[#92400E]">{metrics.fefoCount}</p>
            <p className="text-sm text-[#52606D]">FEFO priority (6–11 mo)</p>
            <p className="text-xs font-semibold text-[#B45309] pt-1">Filter priority →</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setShelfFilter('flagged');
              scrollToQueue();
            }}
            className="text-left rounded-2xl bg-white border border-[#E2E7EB] hover:border-[#0E5A49] p-6 transition-colors cursor-pointer space-y-2"
          >
            <p className="font-mono text-4xl font-semibold tabular-nums text-[#0E5A49]">{metrics.flaggedCount}</p>
            <p className="text-sm text-[#52606D]">Anomalies flagged for review</p>
            <p className="text-xs font-semibold text-[#0E5A49] pt-1">Inspect alerts →</p>
          </button>
        </section>

        {/* Available Medicine Lots Queue */}
        <section id="fefo-queue" className="scroll-mt-24 pt-6 border-t border-[#E3ECE8] space-y-5">
          <div className="space-y-1.5">
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#0F1B24]">
              Available Medicine Lots
            </h2>
            <p className="text-sm sm:text-base text-[#52606D]">
              Sorted by First Expire First Out (FEFO) so valid lots expiring soonest are dispensed before longer-dated stock.
            </p>
          </div>

          {isShowingSample && !loading && (
            <div className="rounded-xl bg-[#EEF6F3] border border-[#CFE5DC] px-4 py-3 text-xs text-[#0E5A49] flex flex-wrap items-center justify-between gap-2">
              <span>
                Showing sample FEFO catalog lots until the first live community medicine lot is donated to Firestore.
              </span>
              <button
                type="button"
                onClick={onGoDonate}
                className="font-semibold underline underline-offset-2 cursor-pointer"
              >
                Post the first live lot
              </button>
            </div>
          )}

          {/* Search + Sort + Grid/List row */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#52606D] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search medicine, salt, lot, city..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#D4DCE2] text-sm text-[#0F1B24] placeholder:text-[#7B8794] focus:outline-none focus:border-[#0E5A49]"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort listings"
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-white border border-[#D4DCE2] text-sm font-medium text-[#0F1B24] focus:outline-none focus:border-[#0E5A49] cursor-pointer"
              >
                <option value="fefo">FEFO: Soonest Expiry First</option>
                <option value="latest">Latest Expiry First</option>
                <option value="qty">Largest Quantity First</option>
              </select>

              <div className="inline-flex items-center p-1 rounded-xl bg-[#EEF2F5]">
                <button
                  type="button"
                  onClick={() => setLayoutMode('grid')}
                  aria-label="Grid view"
                  className={`p-2 rounded-lg cursor-pointer ${
                    layoutMode === 'grid' ? 'bg-white text-[#0F1B24] shadow-xs' : 'text-[#52606D]'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('list')}
                  aria-label="List view"
                  className={`p-2 rounded-lg cursor-pointer ${
                    layoutMode === 'list' ? 'bg-white text-[#0F1B24] shadow-xs' : 'text-[#52606D]'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Shelf-Life Filter Buttons with Counts */}
          <div className="flex items-center gap-2.5 flex-wrap" role="tablist" aria-label="Shelf-life filter">
            <button
              type="button"
              role="tab"
              aria-selected={shelfFilter === 'all'}
              onClick={() => setShelfFilter('all')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                shelfFilter === 'all'
                  ? 'bg-[#0E5A49] border-[#0E5A49] text-white shadow-xs'
                  : 'bg-[#EEF6F3] border-[#CFE5DC] text-[#0E5A49]'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>All Valid</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] tabular-nums ${
                  shelfFilter === 'all' ? 'bg-white/20 text-white' : 'bg-white text-[#0E5A49]'
                }`}
              >
                {metrics.activeLots}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={shelfFilter === 'fefo'}
              onClick={() => setShelfFilter('fefo')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                shelfFilter === 'fefo'
                  ? 'bg-[#B45309] border-[#B45309] text-white shadow-xs'
                  : 'bg-[#FFF8EB] border-[#FCE1A6] text-[#B45309]'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>FEFO Priority</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] tabular-nums ${
                  shelfFilter === 'fefo' ? 'bg-white/20 text-white' : 'bg-white text-[#B45309]'
                }`}
              >
                {metrics.fefoCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={shelfFilter === 'long'}
              onClick={() => setShelfFilter('long')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                shelfFilter === 'long'
                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-xs'
                  : 'bg-[#EFF5FF] border-[#C7DCFD] text-[#1D4ED8]'
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>12+ Months</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] tabular-nums ${
                  shelfFilter === 'long' ? 'bg-white/20 text-white' : 'bg-white text-[#1D4ED8]'
                }`}
              >
                {metrics.longCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={shelfFilter === 'flagged'}
              onClick={() => setShelfFilter('flagged')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                shelfFilter === 'flagged'
                  ? 'bg-[#DC2626] border-[#DC2626] text-white shadow-xs'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Flagged</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] tabular-nums ${
                  shelfFilter === 'flagged' ? 'bg-white/20 text-white' : 'bg-white text-[#B91C1C]'
                }`}
              >
                {metrics.flaggedCount}
              </span>
            </button>
          </div>

          {/* Color-Coded Category Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategoryFilter('All')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === 'All'
                  ? 'bg-[#0F1B24] border-[#0F1B24] text-white'
                  : 'bg-white border-[#D4DCE2] text-[#0F1B24] hover:border-[#0F1B24]'
              }`}
            >
              All
            </button>
            {orderedCategories.map((cat) => {
              const style = CATEGORY_PILL_STYLE[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === cat ? style.active : style.inactive
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-[#52606D] pt-1 border-t border-[#E3ECE8]">
            Showing <span className="font-mono font-medium text-[#0F1B24]">{filtered.length}</span> listings · Ranked FEFO (dispense #1 first)
          </p>

          {/* Catalog Results */}
          {loading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-52 rounded-2xl bg-white border border-[#E2E7EB] p-5 animate-pulse space-y-3">
                  <div className="h-3 w-28 bg-[#EAEFF2] rounded" />
                  <div className="h-6 w-3/4 bg-[#EAEFF2] rounded" />
                  <div className="h-4 w-1/2 bg-[#EAEFF2] rounded" />
                  <div className="pt-8 flex justify-between">
                    <div className="h-4 w-20 bg-[#EAEFF2] rounded" />
                    <div className="h-4 w-24 bg-[#EAEFF2] rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E2E7EB] p-12 text-center space-y-3">
              <h3 className="font-serif text-xl font-medium text-[#0F1B24]">No matching medicine lots</h3>
              <p className="text-sm text-[#52606D]">
                Adjust your search or shelf-life filter, or scan a sealed medicine box to list a new donation.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setShelfFilter('all');
                  setCategoryFilter('All');
                }}
                className="px-4 py-2 rounded-xl border border-[#D4DCE2] text-xs font-semibold text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : layoutMode === 'grid' ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((item, idx) => {
                const tier = getShelfLifeTier(item.expiryDate);
                const months = getMonthsUntilExpiry(item.expiryDate);
                const days = getDaysUntilExpiry(item.expiryDate);
                const isAllocated = item.status === 'Fully Allocated' || item.quantityAvailable === 0;

                return (
                  <article
                    key={item.id}
                    onClick={() => onSelectListing(item)}
                    className="group rounded-2xl bg-white border border-[#E2E7EB] p-5 hover:border-[#0E5A49]/60 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#52606D]">
                        <span className="truncate">
                          {item.category} · {item.form}
                        </span>
                        <span className="font-mono tabular-nums shrink-0 text-[#0E5A49]">
                          {isAllocated ? 'Allocated' : `#${idx + 1} FEFO`}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-serif text-xl font-semibold text-[#0F1B24] group-hover:text-[#0E5A49] transition-colors leading-snug">
                          {item.name}
                        </h3>
                        <p className="text-sm text-[#52606D] mt-0.5 truncate">
                          {item.genericName} · <span className="font-mono tabular-nums">{item.strength}</span>
                        </p>
                      </div>

                      {item.salts && (
                        <p className="text-xs text-[#6B7785] truncate">Salts: {item.salts}</p>
                      )}
                    </div>

                    <div className="space-y-3 pt-3 border-t border-[#F0F3F5]">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-[#52606D]">
                          Exp <strong className="font-mono font-medium text-[#0F1B24] tabular-nums">{formatExpiryLabel(item.expiryDate)}</strong>{' '}
                          <span className={tier === 'fefo' ? 'text-[#B45309] font-medium' : 'text-[#0E5A49]'}>
                            ({months} mo / {Math.max(days, 0)}d)
                          </span>
                        </span>
                        <span className="font-mono font-medium tabular-nums text-[#0F1B24] shrink-0">
                          {item.quantityAvailable} {item.unitLabel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-[#52606D]">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {item.city}
                        </span>

                        {item.anomalyLevel === 'flagged' ? (
                          <span className="inline-flex items-center gap-1 text-[#B91C1C] font-medium shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Review
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#0E5A49] shrink-0">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {item.ocrScanned ? 'OCR checked' : 'Sealed'}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-[#E2E7EB] rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-[#E2E7EB] text-xs font-medium text-[#52606D]">
                    <th className="px-5 py-3">Medicine &amp; Generic</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Lot</th>
                    <th className="px-4 py-3">Expiry (FEFO)</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-5 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F3F5] text-sm">
                  {filtered.map((item) => {
                    const months = getMonthsUntilExpiry(item.expiryDate);
                    const tier = getShelfLifeTier(item.expiryDate);
                    return (
                      <tr
                        key={item.id}
                        onClick={() => onSelectListing(item)}
                        className="hover:bg-[#F7F8F9] transition-colors cursor-pointer"
                      >
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-[#0F1B24]">
                            {item.name} <span className="font-mono text-xs text-[#52606D]">{item.strength}</span>
                          </p>
                          <p className="text-xs text-[#52606D]">{item.genericName}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#52606D]">{item.category}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#52606D] tabular-nums">{item.lotNumber}</td>
                        <td className="px-4 py-3.5 text-xs">
                          <span className="font-mono tabular-nums text-[#0F1B24]">{formatExpiryLabel(item.expiryDate)}</span>{' '}
                          <span className={tier === 'fefo' ? 'text-[#B45309]' : 'text-[#0E5A49]'}>({months} mo)</span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0F1B24]">
                          {item.quantityAvailable} {item.unitLabel}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#52606D]">{item.city}</td>
                        <td className="px-5 py-3.5 text-right text-xs font-medium text-[#0E5A49]">
                          {item.status === 'Available' ? (item.prescriptionRequired ? 'Rx Required' : 'OTC Free') : item.status}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
