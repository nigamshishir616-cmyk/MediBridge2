import React, { useMemo, useState } from 'react';
import { Clock, MapPin } from 'lucide-react';
import { DEMO_PARTNERS } from '../data/partners';
import type { PartnerOrg } from '../types';

type PartnerFilter = 'All' | PartnerOrg['type'];

export const PartnersView: React.FC = () => {
  const [filter, setFilter] = useState<PartnerFilter>('All');

  const filtered = useMemo(
    () => (filter === 'All' ? DEMO_PARTNERS : DEMO_PARTNERS.filter((p) => p.type === filter)),
    [filter]
  );

  return (
    <div className="space-y-0">
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 pb-9 bg-gradient-to-b from-[#ECFAFC] via-[#F4FCFD] to-[#F7F8F9] border-b border-[#D9EEF2]">
        <div className="max-w-7xl mx-auto space-y-4">
          <p className="text-xs sm:text-sm font-semibold text-[#0E7490]">
            Physical Seal-Check &amp; Pickup Hubs
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#0F1B24] tracking-tight">
            Community Partners
          </h1>
          <p className="text-sm sm:text-base text-[#52606D] max-w-2xl leading-relaxed">
            Participating hospitals, ambulance dispatch hubs, neighborhood pharmacies, and surplus medicine partners supporting safe,{' '}
            <span className="font-semibold text-[#0E7490]">100% free handoffs</span>.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            {(['All', 'Hospital', 'Pharmacy', 'Medicine Company'] as PartnerFilter[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setFilter(type)}
                className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === type
                    ? 'bg-[#0E7490] border-[#0E7490] text-white shadow-xs'
                    : 'bg-white border-[#B3EBF2] text-[#0E7490] hover:bg-[#ECFAFC]'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((partner) => (
            <article
              key={partner.id}
              className="rounded-3xl bg-white border border-[#DCE7EB] hover:border-[#0E7490] p-6 transition-colors flex flex-col justify-between gap-5"
            >
              <div className="space-y-2">
                <p className="text-xs text-[#0E7490] font-semibold">{partner.type}</p>
                <h2 className="font-serif text-xl font-semibold text-[#0F1B24] leading-snug">{partner.name}</h2>
                <p className="text-sm text-[#52606D]">{partner.role}</p>
                <p className="text-xs text-[#6B7785]">{partner.specialties.join(' · ')}</p>
              </div>
              <div className="pt-4 border-t border-[#EDF2F5] space-y-2 text-xs text-[#52606D]">
                <p className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-[#0E7490]" />
                  {partner.city}
                </p>
                <p className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 shrink-0 text-[#0E7490]" />
                  {partner.hours}
                </p>
                <p className="text-[#6B7785] pt-0.5">{partner.contactNote}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
