import React, { useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, FileCheck2, Loader2, Truck, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  HANDOFF_METHODS,
  PICKUP_TIME_SLOTS,
  RECIPIENT_TYPES,
  type HandoffMethod,
  type MedicineListing,
  type RecipientType,
  type RequestUrgency,
  type RxVerificationStatus,
} from '../types';
import {
  evaluateRequestAnomalies,
  generatePickupCode,
  isNonNativeImageFile,
  readFileAsDataUrl,
} from '../utils/medicine';

interface RequestModalProps {
  listing: MedicineListing | null;
  user: User | null;
  onRequireSignIn: () => void;
  onClose: () => void;
  onSuccess: (pickupCode: string) => void;
}

interface DispatchOption {
  id: 'ambulance' | 'courier' | 'hub' | 'volunteer';
  label: string;
  description: string;
  firestoreMethod: HandoffMethod;
}

const DISPATCH_OPTIONS: DispatchOption[] = [
  {
    id: 'ambulance',
    label: 'Hospital / Ambulance Pickup',
    description: 'Hospital transport or ambulance arrives directly to collect & dispense',
    firestoreMethod: 'Hospital Pickup',
  },
  {
    id: 'courier',
    label: 'Physical Courier Dispatch',
    description: 'Request a dedicated courier pickup for clinic or patient handoff',
    firestoreMethod: 'Donor Drop-off',
  },
  {
    id: 'hub',
    label: 'Pharmacy Hub Dispense',
    description: 'Verified counter inspection & free dispensing at a partner pharmacy',
    firestoreMethod: 'Community Pharmacy Hub',
  },
  {
    id: 'volunteer',
    label: 'Clinic / Volunteer Pickup',
    description: 'Authorized volunteer or clinic staff collects the sealed lot',
    firestoreMethod: 'Hospital Pickup',
  },
];

export const RequestModal: React.FC<RequestModalProps> = ({
  listing,
  user,
  onRequireSignIn,
  onClose,
  onSuccess,
}) => {
  const [recipientName, setRecipientName] = useState(user?.displayName || '');
  const [recipientType, setRecipientType] = useState<RecipientType>('Individual in Need');
  const [organizationId, setOrganizationId] = useState('');
  const [contactInfo, setContactInfo] = useState(user?.email || '');
  const [quantityRequested, setQuantityRequested] = useState(
    listing ? Math.min(30, listing.quantityAvailable) : 1
  );
  const [urgency, setUrgency] = useState<RequestUrgency>('Routine');
  const [reason, setReason] = useState('');
  const [handoffMethod, setHandoffMethod] = useState<HandoffMethod>(
    listing?.handoffOptions?.[0] || HANDOFF_METHODS[0]
  );
  const [preferredPickupDate, setPreferredPickupDate] = useState(() => {
    const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [preferredPickupSlot, setPreferredPickupSlot] = useState(PICKUP_TIME_SLOTS[0]);
  const [pickupLocationNote, setPickupLocationNote] = useState(listing?.pickupAddress || '');
  const [dispatchMode, setDispatchMode] = useState<DispatchOption['id']>('ambulance');
  const [vehicleOrCourierNote, setVehicleOrCourierNote] = useState('');

  // Prescription verification state
  const [rxStatus, setRxStatus] = useState<RxVerificationStatus>(
    listing?.prescriptionRequired ? 'Not Provided' : 'Not Required'
  );
  const [rxSummary, setRxSummary] = useState('');
  const [rxChecking, setRxChecking] = useState(false);
  const [rxError, setRxError] = useState('');
  const [rxPreview, setRxPreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!listing) return;
    const allowed =
      listing.handoffOptions && listing.handoffOptions.length > 0
        ? listing.handoffOptions
        : HANDOFF_METHODS;
    setQuantityRequested(Math.min(30, Math.max(1, listing.quantityAvailable)));
    setHandoffMethod(allowed[0]);
    const matchingDispatch =
      DISPATCH_OPTIONS.find((opt) => opt.firestoreMethod === allowed[0]) || DISPATCH_OPTIONS[0];
    setDispatchMode(matchingDispatch.id);
    setPickupLocationNote(listing.pickupAddress || '');
    setVehicleOrCourierNote('');
    setRxStatus(listing.prescriptionRequired ? 'Not Provided' : 'Not Required');
    setRxSummary('');
    setRxError('');
    setRxPreview(null);
    setFormError('');
    setReason('');
    setUrgency('Routine');
  }, [listing]);

  useEffect(() => {
    if (user?.displayName) {
      setRecipientName((prev) => prev || user.displayName || '');
    }
    if (user?.email) {
      setContactInfo((prev) => prev || user.email || '');
    }
  }, [user?.displayName, user?.email]);

  if (!listing) return null;

  const allowedMethods =
    listing.handoffOptions && listing.handoffOptions.length > 0
      ? listing.handoffOptions
      : HANDOFF_METHODS;

  const handleRxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRxError('');
    setRxChecking(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (!isNonNativeImageFile(file) && file.type.startsWith('image/')) {
        setRxPreview(dataUrl);
      } else {
        setRxPreview(null);
      }

      const resp = await fetch('/api/rx/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl,
          fileName: file.name,
          mimeType: file.type,
          listing: {
            name: listing.name,
            genericName: listing.genericName,
            salts: listing.salts || '',
            strength: listing.strength,
            form: listing.form,
            prescriptionRequired: listing.prescriptionRequired,
          },
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Could not verify prescription.');
      }
      if (json.previewDataUrl) setRxPreview(json.previewDataUrl);
      setRxStatus(json.status as RxVerificationStatus);
      const warns = Array.isArray(json.warnings) && json.warnings.length > 0 ? ` Warnings: ${json.warnings.join('; ')}` : '';
      setRxSummary(`${json.summary || ''}${warns}`.slice(0, 490));
    } catch (err) {
      setRxError(err instanceof Error ? err.message : 'Prescription verification failed.');
    } finally {
      setRxChecking(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (listing.isDemo) {
      setFormError('This is a sample catalog lot. Donate a live lot or pick a community-listed medicine to submit a Firestore request.');
      return;
    }
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!user.emailVerified) {
      setFormError('Your Google account email must be verified before requesting medicines.');
      return;
    }

    const qty = Math.floor(Number(quantityRequested));
    if (!Number.isFinite(qty) || qty < 1 || qty > listing.quantityAvailable) {
      setFormError(`Please enter a quantity between 1 and ${listing.quantityAvailable}.`);
      return;
    }
    if (recipientName.trim().length < 2) {
      setFormError('Please enter the recipient or organization name.');
      return;
    }
    if (contactInfo.trim().length < 4) {
      setFormError('Please enter a valid contact email or phone number for handoff coordination.');
      return;
    }
    if (reason.trim().length < 5) {
      setFormError('Please provide a brief clinical or community need summary (at least 5 characters).');
      return;
    }

    const pickupCode = generatePickupCode();
    const anomaly = evaluateRequestAnomalies(
      { quantityRequested: qty, urgency, rxVerificationStatus: rxStatus, recipientType },
      listing
    );

    const selectedDispatch = DISPATCH_OPTIONS.find((opt) => opt.id === dispatchMode) || DISPATCH_OPTIONS[0];
    const encodedNoteParts = [
      `[${selectedDispatch.label}]`,
      vehicleOrCourierNote.trim(),
      pickupLocationNote.trim(),
    ].filter(Boolean);
    const combinedPickupNote = encodedNoteParts.join(' · ').slice(0, 200);

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        listingId: listing.id,
        donorUid: listing.donorUid,
        requesterUid: user.uid,
        listingName: listing.name.slice(0, 140),
        listingStrength: listing.strength.slice(0, 60),
        unitLabel: listing.unitLabel.slice(0, 30),
        quantityRequested: qty,
        recipientName: recipientName.trim().slice(0, 120),
        recipientType,
        organizationId: organizationId.trim().slice(0, 80),
        contactInfo: contactInfo.trim().slice(0, 160),
        urgency,
        reason: reason.trim().slice(0, 1000),
        handoffMethod: allowedMethods.includes(selectedDispatch.firestoreMethod)
          ? selectedDispatch.firestoreMethod
          : handoffMethod,
        preferredPickupSlot: preferredPickupSlot.slice(0, 60),
        pickupLocationNote: combinedPickupNote,
        pickupCode,
        rxVerificationStatus: rxStatus,
        rxSummary: rxSummary.slice(0, 500),
        anomalyLevel: anomaly.level,
        anomalyFlags: anomaly.flags.slice(0, 10).map((f) => f.slice(0, 240)),
        status: 'Pending Review',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(preferredPickupDate)) {
        payload.preferredPickupDate = preferredPickupDate;
      }
      await addDoc(collection(db, 'donationRequests'), payload);
      onSuccess(pickupCode);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to submit request.');
      console.error('Failed to create donationRequest:', err);
      try {
        handleFirestoreError(err, OperationType.CREATE, 'donationRequests');
      } catch {
        // Logged structured diagnostic; displayed inline above
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-[#E2E7EB] max-h-[92vh] overflow-y-auto"
      >
        <div className="sticky top-0 bg-white/95 backdrop-blur-md border-b border-[#E2E7EB] px-6 py-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#0E5A49]">
              Everybody gets it free · Physical courier, ambulance &amp; dispensing
            </p>
            <h2 className="font-serif text-xl font-medium text-[#0F1B24] mt-0.5">
              {listing.name} ({listing.strength})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#52606D] hover:bg-[#F1F4F6] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {listing.isDemo && (
            <div className="rounded-xl bg-amber-50 text-amber-900 px-4 py-3 text-xs">
              Sample listing preview: live Firestore requests can only be submitted on real community-donated lots.
            </div>
          )}

          {!user && (
            <div className="rounded-xl bg-[#EEF4F2] px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-xs text-[#0F5C4D]">Sign in with your verified Google account to coordinate pickup.</p>
              <button
                type="button"
                onClick={onRequireSignIn}
                className="px-3.5 py-1.5 rounded-lg bg-[#0F5C4D] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Sign in
              </button>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">Recipient or Clinic Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
                placeholder="e.g. Mercy Outpatient Clinic"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">Recipient Type</label>
              <select
                value={recipientType}
                onChange={(e) => setRecipientType(e.target.value as RecipientType)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
              >
                {RECIPIENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">
                Quantity Needed (max {listing.quantityAvailable} {listing.unitLabel})
              </label>
              <input
                type="number"
                required
                min={1}
                max={listing.quantityAvailable}
                value={quantityRequested}
                onChange={(e) => setQuantityRequested(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] font-mono text-sm tabular-nums focus:outline-none focus:border-[#0F5C4D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">Urgency</label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as RequestUrgency)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
              >
                <option value="Routine">Routine</option>
                <option value="Urgent">Urgent</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">Contact Email or Phone (private)</label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={160}
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
                placeholder="Shared only with this donor"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">License / Organization ID (optional)</label>
              <input
                type="text"
                maxLength={80}
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
                placeholder="Clinic or NGO reg. number"
              />
            </div>
          </div>

          {/* Physical Courier, Ambulance & Dispense Scheduling */}
          <div className="pt-4 border-t border-[#E2E7EB] space-y-3.5">
            <p className="text-xs font-semibold text-[#0F1B24] flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#0E5A49]" />
              Physical Pickup, Ambulance &amp; Courier Dispatch
            </p>

            <div className="grid sm:grid-cols-2 gap-2.5">
              {DISPATCH_OPTIONS.map((opt) => {
                const selected = dispatchMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDispatchMode(opt.id);
                      if (allowedMethods.includes(opt.firestoreMethod)) {
                        setHandoffMethod(opt.firestoreMethod);
                      }
                    }}
                    className={`text-left rounded-xl p-3 border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0E5A49] bg-[#EEF6F3]'
                        : 'border-[#D4DCE2] bg-white hover:border-[#0E5A49]/60'
                    }`}
                  >
                    <p className={`text-xs font-semibold ${selected ? 'text-[#0E5A49]' : 'text-[#0F1B24]'}`}>
                      {opt.label}
                    </p>
                    <p className="text-[11px] text-[#52606D] mt-0.5 leading-snug">{opt.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#52606D] mb-1">Handoff Channel</label>
                <select
                  value={handoffMethod}
                  onChange={(e) => setHandoffMethod(e.target.value as HandoffMethod)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-xs bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {allowedMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#52606D] mb-1">Preferred Date</label>
                <input
                  type="date"
                  value={preferredPickupDate}
                  onChange={(e) => setPreferredPickupDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] font-mono text-xs focus:outline-none focus:border-[#0E5A49]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#52606D] mb-1">Time Slot</label>
                <select
                  value={preferredPickupSlot}
                  onChange={(e) => setPreferredPickupSlot(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-xs bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {PICKUP_TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#0F1B24] mb-1">
                  Pickup location address
                </label>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={pickupLocationNote}
                  onChange={(e) => setPickupLocationNote(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-xs focus:outline-none focus:border-[#0E5A49]"
                  placeholder="Enter full pickup street address, hospital ambulance bay, gate, pharmacy counter, or landmark..."
                />
              </div>
              <div>
                <label className="block text-xs text-[#52606D] mb-1">
                  Ambulance / courier ID or cold-pack note (optional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={vehicleOrCourierNote}
                  onChange={(e) => setVehicleOrCourierNote(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4DCE2] text-xs focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Unit AMB-14, bring insulated pack"
                />
              </div>
            </div>
          </div>

          {/* Prescription Verification */}
          <div className="pt-4 border-t border-[#E2E7EB] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#0F1B24]">
                  Prescription Verification {listing.prescriptionRequired ? '(Recommended / Required)' : '(Optional OTC)'}
                </p>
                <p className="text-xs text-[#52606D]">
                  Upload JPG, PNG, WebP, HEIC, TIFF, BMP, or PDF to check drug name, salts, strength, and date.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4DCE2] bg-white text-xs font-medium text-[#0F1B24] hover:border-[#0F5C4D] hover:text-[#0F5C4D] transition-colors whitespace-nowrap cursor-pointer">
                {rxChecking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {rxChecking ? 'Checking...' : 'Check Rx'}
                <input
                  type="file"
                  accept="image/*,.heic,.haik,.heif,.avif,.tif,.tiff,.bmp,.pdf"
                  className="sr-only"
                  onChange={handleRxUpload}
                />
              </label>
            </div>

            {rxError && <p className="text-xs text-red-700">{rxError}</p>}

            {rxStatus !== 'Not Required' && rxStatus !== 'Not Provided' && (
              <div
                className={`rounded-xl p-3.5 text-xs space-y-1.5 ${
                  rxStatus === 'Verified'
                    ? 'bg-[#EEF4F2] text-[#0F5C4D]'
                    : rxStatus === 'Flagged'
                    ? 'bg-red-50 text-red-900'
                    : 'bg-amber-50 text-amber-900'
                }`}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  {rxStatus === 'Verified' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : rxStatus === 'Flagged' ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <FileCheck2 className="w-4 h-4" />
                  )}
                  Prescription Status: {rxStatus}
                </p>
                {rxSummary && <p className="leading-relaxed">{rxSummary}</p>}
              </div>
            )}

            {rxPreview && (
              <img
                src={rxPreview}
                alt="Uploaded prescription preview"
                className="h-28 w-auto rounded-lg border border-[#E2E7EB] object-contain"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#0F1B24] mb-1">Clinical or Community Need Summary</label>
            <textarea
              required
              minLength={5}
              maxLength={1000}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
              placeholder="Briefly describe who will receive this free donation and confirm cold-chain transport if applicable."
            />
          </div>

          {formError && <p className="text-xs text-red-700 font-medium">{formError}</p>}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-[#D4DCE2] text-sm font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || listing.isDemo}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F5C4D] text-white text-sm font-semibold hover:bg-[#0B463B] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit Free Request
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
