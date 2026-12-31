import React from 'react';
import { CalendarCheck2, Lock, PackageCheck, ShieldAlert, ThermometerSnowflake } from 'lucide-react';

const RULES = [
  {
    icon: CalendarCheck2,
    title: '01. Six-Month Minimum Remaining Validity',
    body: 'Every medicine lot must have at least 180 full days remaining before its printed expiry date. Both the intake form and Firestore security rules enforce this invariant automatically on creation.',
  },
  {
    icon: PackageCheck,
    title: '02. Factory-Sealed & Unopened Packaging Only',
    body: 'Only intact blister strips, sealed induction bottles, unopened foil pouches, and legible cartons are accepted. Loose pills, opened syrups, or missing batch labels are strictly rejected.',
  },
  {
    icon: ShieldAlert,
    title: '03. Prohibited & Controlled Substances',
    body: 'Opioids, sedatives, benzodiazepines, stimulants, and other controlled substances are never permitted on MediBridge. Automated anomaly rules flag restricted drug names immediately.',
  },
  {
    icon: ThermometerSnowflake,
    title: '04. Cold-Chain & Storage Integrity',
    body: 'Donors must confirm label-compliant storage since purchase. Refrigerated (2–8°C) lots display transfer notices so recipients bring insulated packs during physical pickup.',
  },
  {
    icon: Lock,
    title: '05. Zero PII in Public Catalog',
    body: 'Public medicine listings never store personal email addresses, phone numbers, or home street addresses. Private contact details, prescription notes, and pickup codes (MB-XXXX) live exclusively in isolated request records readable only by the donor and requester.',
  },
];

export const PolicyView: React.FC = () => {
  return (
    <div className="space-y-0">
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 pb-9 bg-gradient-to-b from-[#F5F3FF] via-[#FAF9FF] to-[#F7F8F9] border-b border-[#E5DFFD]">
        <div className="max-w-4xl mx-auto space-y-4">
          <p className="text-xs sm:text-sm font-semibold text-[#6D28D9]">
            Clinical Safety · Everybody Gets It Free
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#0F1B24] tracking-tight">
            Safety &amp; Eligibility Policy
          </h1>
          <p className="text-sm sm:text-base text-[#52606D] leading-relaxed max-w-2xl">
            All medicines on MediBridge are donated and dispensed 100% free of cost. These standards protect patients, hospitals, ambulances, and donors while keeping First Expire First Out (FEFO) stock safe and auditable.
          </p>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-5">
        <div className="divide-y divide-[#ECE8F8] bg-white rounded-3xl border border-[#E2DAF6]">
          {RULES.map((rule) => {
            const Icon = rule.icon;
            return (
              <section key={rule.title} className="p-6 flex items-start gap-4">
                <div className="w-11 h-11 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#0F1B24]">{rule.title}</h2>
                  <p className="text-sm text-[#52606D] leading-relaxed">{rule.body}</p>
                </div>
              </section>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#EEF6F3] border border-[#CFE5DC] p-5 text-xs sm:text-sm text-[#0E5A49] leading-relaxed">
          Notice: Automated OCR extraction and prescription verification assist human review and do not replace a licensed pharmacist&apos;s visual inspection at the physical handoff counter.
        </div>
      </div>
    </div>
  );
};
