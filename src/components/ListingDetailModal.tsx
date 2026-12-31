import React from 'react';
import { AlertTriangle, Calendar, MapPin, Package, ShieldCheck, Thermometer, X } from 'lucide-react';
import type { MedicineListing } from '../types';
import { formatExpiryLabel, getDaysUntilExpiry, getMonthsUntilExpiry, getShelfLifeTier } from '../utils/medicine';

interface ListingDetailModalProps {
  listing: MedicineListing | null;
  onClose: () => void;
  onRequest: (listing: MedicineListing) => void;
  currentUid?: string;
}

export const ListingDetailModal: React.FC<ListingDetailModalProps> = ({
  listing,
  onClose,
  onRequest,
  currentUid,
}) => {
  if (!listing) return null;

  const days = getDaysUntilExpiry(listing.expiryDate);
  const months = getMonthsUntilExpiry(listing.expiryDate);
  const tier = getShelfLifeTier(listing.expiryDate);
  const isOwner = Boolean(currentUid && listing.donorUid === currentUid);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="listing-detail-title"
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-[#E2E7EB] max-h-[90vh] overflow-y-auto"
      >
        <div className="sticky top-0 bg-white/95 backdrop-blur-md border-b border-[#E2E7EB] px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[#52606D]">
              {listing.category} · {listing.form} · {tier === 'fefo' ? 'FEFO Priority Lot' : '12+ Months Valid'}
            </p>
            <h2 id="listing-detail-title" className="font-serif text-2xl font-medium text-[#0F1B24] mt-0.5 truncate">
              {listing.name}
            </h2>
            <p className="text-sm text-[#52606D]">
              {listing.genericName} · <span className="font-mono tabular-nums">{listing.strength}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#52606D] hover:bg-[#F1F4F6] hover:text-[#0F1B24] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {listing.isDemo && (
            <div className="rounded-xl bg-[#EEF4F2] px-4 py-3 text-xs text-[#0F5C4D]">
              Sample catalog lot shown for exploration. Donate a live sealed medicine or sign in to place a real Firestore allocation request.
            </div>
          )}

          {/* Key Quantitative Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-[#E2E7EB]">
            <div>
              <p className="text-xs text-[#52606D]">Available</p>
              <p className="font-mono text-lg font-medium tabular-nums text-[#0F1B24] mt-0.5">
                {listing.quantityAvailable} {listing.unitLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#52606D]">Expiry Date</p>
              <p className="font-mono text-lg font-medium tabular-nums text-[#0F1B24] mt-0.5">
                {formatExpiryLabel(listing.expiryDate)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#52606D]">Remaining</p>
              <p className="font-mono text-lg font-medium tabular-nums text-[#0F5C4D] mt-0.5">
                {months} mo ({Math.max(days, 0)}d)
              </p>
            </div>
            <div>
              <p className="text-xs text-[#52606D]">Lot / Batch</p>
              <p className="font-mono text-sm font-medium tabular-nums text-[#0F1B24] mt-1.5 break-all">
                {listing.lotNumber}
              </p>
            </div>
          </div>

          {/* Core Details */}
          <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-[#52606D]">Active Salts / Composition</dt>
              <dd className="text-[#0F1B24] mt-0.5">{listing.salts || `${listing.genericName} ${listing.strength}`}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#52606D]">Manufacturer</dt>
              <dd className="text-[#0F1B24] mt-0.5">{listing.manufacturer || 'Not specified'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#52606D]">Original Context</dt>
              <dd className="text-[#0F1B24] mt-0.5">{listing.originalIllness}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#52606D]">Donor &amp; Preferred Recipient</dt>
              <dd className="text-[#0F1B24] mt-0.5">
                {listing.donorName} ({listing.donorType}) · {listing.preferredRecipient}
              </dd>
            </div>
            <div className="flex items-start gap-2">
              <Thermometer className="w-4 h-4 text-[#0F5C4D] mt-0.5 shrink-0" />
              <div>
                <dt className="text-xs text-[#52606D]">Storage Condition</dt>
                <dd className="text-[#0F1B24] mt-0.5">{listing.storage}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#0E5A49] mt-0.5 shrink-0" />
              <div>
                <dt className="text-xs text-[#52606D]">Pickup City, Window &amp; Address</dt>
                <dd className="text-[#0F1B24] mt-0.5">
                  {listing.city} · {listing.pickupWindow}
                </dd>
                {listing.pickupAddress && (
                  <dd className="text-xs text-[#52606D] mt-1">{listing.pickupAddress}</dd>
                )}
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Package className="w-4 h-4 text-[#0E5A49] mt-0.5 shrink-0" />
              <div>
                <dt className="text-xs text-[#52606D]">Physical Pickup, Ambulance &amp; Courier</dt>
                <dd className="text-[#0F1B24] mt-0.5">
                  {(listing.handoffOptions && listing.handoffOptions.length > 0
                    ? listing.handoffOptions
                    : ['Hospital Pickup', 'Community Pharmacy Hub']
                  )
                    .map((m) =>
                      m === 'Hospital Pickup'
                        ? 'Hospital / Ambulance Pickup'
                        : m === 'Donor Drop-off'
                        ? 'Courier / Donor Drop-off'
                        : m
                    )
                    .join(' · ')}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Calendar className="w-4 h-4 text-[#0F5C4D] mt-0.5 shrink-0" />
              <div>
                <dt className="text-xs text-[#52606D]">Prescription Policy</dt>
                <dd className="text-[#0F1B24] mt-0.5">
                  {listing.prescriptionRequired ? 'Valid prescription check required' : 'No prescription required (OTC)'}
                </dd>
              </div>
            </div>
          </dl>

          {/* Safety Attestations */}
          <div className="rounded-xl bg-[#F7F8F9] p-4 space-y-2">
            <p className="text-xs font-semibold text-[#0F1B24] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0F5C4D]" />
              Donor Safety Attestations
            </p>
            <p className="text-xs text-[#52606D]">
              Factory seal intact · Stored properly · Lot &amp; expiry label legible
              {listing.ocrScanned ? ' · OCR packaging scanned' : ''}
            </p>
          </div>

          {listing.anomalyFlags && listing.anomalyFlags.length > 0 && (
            <div
              className={`rounded-xl p-4 space-y-1.5 ${
                listing.anomalyLevel === 'flagged'
                  ? 'bg-red-50 text-red-900'
                  : 'bg-amber-50 text-amber-900'
              }`}
            >
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                {listing.anomalyLevel === 'flagged' ? 'Safety Review Flag' : 'Dispensing Notice'}
              </p>
              <ul className="text-xs space-y-1 list-disc list-inside">
                {listing.anomalyFlags.map((flag, idx) => (
                  <li key={idx}>{flag}</li>
                ))}
              </ul>
            </div>
          )}

          {listing.notes && (
            <div className="text-sm text-[#52606D]">
              <p className="text-xs font-semibold text-[#0F1B24] mb-1">Donor Notes</p>
              <p className="leading-relaxed">{listing.notes}</p>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 bg-white border-t border-[#E2E7EB] px-6 py-4 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-lg border border-[#D4DCE2] text-sm font-medium text-[#0F1B24] hover:bg-[#F7F8F9] transition-colors cursor-pointer"
          >
            Close
          </button>
          {listing.status === 'Available' && listing.quantityAvailable > 0 && !isOwner && (
            <button
              type="button"
              onClick={() => onRequest(listing)}
              className="px-5 py-2.5 rounded-lg bg-[#0F5C4D] text-white text-sm font-semibold hover:bg-[#0B463B] transition-colors cursor-pointer"
            >
              Request Free Allocation
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
