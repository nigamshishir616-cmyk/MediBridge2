import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { Check, Copy, Loader2, Pause, Pencil, Play, ShieldCheck, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  HANDOFF_METHODS,
  STORAGE_CONDITIONS,
  type DonationRequest,
  type HandoffMethod,
  type MedicineListing,
  type StorageCondition,
} from '../types';
import { formatExpiryLabel } from '../utils/medicine';

interface RequestsViewProps {
  user: User | null;
  onRequireSignIn: () => void;
  incomingRequests: DonationRequest[];
  outgoingRequests: DonationRequest[];
  myListings: MedicineListing[];
  allListings: MedicineListing[];
}

export const RequestsView: React.FC<RequestsViewProps> = ({
  user,
  onRequireSignIn,
  incomingRequests,
  outgoingRequests,
  myListings,
  allListings,
}) => {
  const [tab, setTab] = useState<'incoming' | 'outgoing' | 'listings'>('incoming');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [editingLot, setEditingLot] = useState<MedicineListing | null>(null);
  const [editCity, setEditCity] = useState('');
  const [editStorage, setEditStorage] = useState<StorageCondition>('Room Temperature (15–25°C)');
  const [editPickupWindow, setEditPickupWindow] = useState('');
  const [editPickupAddress, setEditPickupAddress] = useState('');
  const [editHandoffOptions, setEditHandoffOptions] = useState<HandoffMethod[]>(['Community Pharmacy Hub']);
  const [editNotes, setEditNotes] = useState('');
  const [auditingReqId, setAuditingReqId] = useState<string | null>(null);
  const [reqAudits, setReqAudits] = useState<Record<string, { level: string; summary: string; flags: string[] }>>({});

  if (!user) {
    return (
      <div className="space-y-0">
        <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 pb-9 bg-gradient-to-b from-[#FFF8EB] via-[#FFFBF2] to-[#F7F8F9] border-b border-[#F7E5C0]">
          <div className="max-w-5xl mx-auto space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-[#B45309]">
              Private Allocation Queue · Everybody Gets It Free
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#0F1B24] tracking-tight">
              Requests &amp; Pickup Codes
            </h1>
            <p className="text-sm sm:text-base text-[#52606D] max-w-2xl leading-relaxed">
              Manage incoming hospital, ambulance, and patient requests, approve free handoffs, and share pickup confirmation codes (<span className="font-mono">MB-XXXX</span>).
            </p>
          </div>
        </section>
        <div className="max-w-xl mx-auto px-4 sm:px-6 pt-10">
          <div className="rounded-3xl bg-white border border-[#FCE1A6] p-10 text-center space-y-4">
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#0F1B24]">Sign in to view your queue</h2>
            <p className="text-sm text-[#52606D]">
              Contact details, pickup addresses, prescription summaries, and confirmation codes are strictly isolated to the donor and requester.
            </p>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-6 py-3 rounded-xl bg-[#B45309] text-white text-sm font-semibold hover:bg-[#92400E] transition-colors cursor-pointer shadow-xs"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      </div>
    );
  }

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  // Atomic approval batch matching firestore.rules getAfter() invariant
  const handleApprove = async (req: DonationRequest) => {
    setActionError('');
    const parent = myListings.find((l) => l.id === req.listingId) || allListings.find((l) => l.id === req.listingId);
    if (!parent) {
      setActionError('Parent medicine listing could not be found.');
      return;
    }
    if (parent.status === 'Fully Allocated') {
      setActionError('This medicine lot is already fully allocated.');
      return;
    }
    const nextQty = parent.quantityAvailable - req.quantityRequested;
    if (nextQty < 0) {
      setActionError('Not enough remaining stock to approve this request.');
      return;
    }

    setBusyId(req.id);
    try {
      const batch = writeBatch(db);
      const listingRef = doc(db, 'listings', parent.id);
      const reqRef = doc(db, 'donationRequests', req.id);

      batch.update(listingRef, {
        quantityAvailable: nextQty,
        status: nextQty === 0 ? 'Fully Allocated' : parent.status,
        updatedAt: serverTimestamp(),
      });
      batch.update(reqRef, {
        status: 'Approved',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to approve request.');
      try {
        handleFirestoreError(err, OperationType.WRITE, `donationRequests/${req.id}`);
      } catch {
        // Logged structured diagnostic; displayed inline
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateRequestStatus = async (reqId: string, status: 'Declined' | 'Handed Off') => {
    setActionError('');
    setBusyId(reqId);
    try {
      await updateDoc(doc(db, 'donationRequests', reqId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update request status.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `donationRequests/${reqId}`);
      } catch {
        // Logged structured diagnostic; displayed inline
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePause = async (listing: MedicineListing) => {
    if (listing.status === 'Fully Allocated') return;
    setActionError('');
    setBusyId(listing.id);
    try {
      await updateDoc(doc(db, 'listings', listing.id), {
        status: listing.status === 'Paused' ? 'Available' : 'Paused',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update listing status.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
      } catch {
        // Logged structured diagnostic; displayed inline
      }
    } finally {
      setBusyId(null);
    }
  };

  const startEditLot = (lot: MedicineListing) => {
    setActionError('');
    setEditingLot(lot);
    setEditCity(lot.city);
    setEditStorage(lot.storage);
    setEditPickupWindow(lot.pickupWindow);
    setEditPickupAddress(lot.pickupAddress || '');
    setEditHandoffOptions(
      lot.handoffOptions && lot.handoffOptions.length > 0 ? lot.handoffOptions : ['Community Pharmacy Hub']
    );
    setEditNotes(lot.notes || '');
  };

  const toggleEditHandoff = (method: HandoffMethod) => {
    setEditHandoffOptions((prev) => {
      if (prev.includes(method)) {
        return prev.length === 1 ? prev : prev.filter((m) => m !== method);
      }
      return [...prev, method];
    });
  };

  const handleSaveLotEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLot) return;
    if (editCity.trim().length < 2) {
      setActionError('City must be at least 2 characters.');
      return;
    }
    setActionError('');
    setBusyId(editingLot.id);
    try {
      await updateDoc(doc(db, 'listings', editingLot.id), {
        pickupWindow: editPickupWindow.trim().slice(0, 120),
        pickupAddress: editPickupAddress.trim().slice(0, 200),
        handoffOptions: editHandoffOptions,
        notes: editNotes.trim().slice(0, 1000),
        city: editCity.trim().slice(0, 100),
        storage: editStorage,
        updatedAt: serverTimestamp(),
      });
      setEditingLot(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save listing updates.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `listings/${editingLot.id}`);
      } catch {
        // Logged structured diagnostic; displayed inline
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAuditRequest = async (req: DonationRequest) => {
    setActionError('');
    setAuditingReqId(req.id);
    try {
      const resp = await fetch('/api/audit/anomaly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'donationRequest',
          listingName: req.listingName,
          listingStrength: req.listingStrength,
          quantityRequested: req.quantityRequested,
          unitLabel: req.unitLabel,
          recipientType: req.recipientType,
          urgency: req.urgency,
          rxVerificationStatus: req.rxVerificationStatus,
          handoffMethod: req.handoffMethod,
          ruleFlags: req.anomalyFlags || [],
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Could not run anomaly audit.');
      }
      setReqAudits((prev) => ({
        ...prev,
        [req.id]: {
          level: String(json.level || 'clean'),
          summary: String(json.summary || ''),
          flags: Array.isArray(json.flags) ? json.flags.map(String) : [],
        },
      }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Anomaly audit failed.');
    } finally {
      setAuditingReqId(null);
    }
  };

  const handleDeleteListing = async (listingId: string) => {
    setActionError('');
    setBusyId(listingId);
    try {
      await deleteDoc(doc(db, 'listings', listingId));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete listing.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `listings/${listingId}`);
      } catch {
        // Logged structured diagnostic; displayed inline
      }
    } finally {
      setBusyId(null);
    }
  };

  const renderRequestCard = (req: DonationRequest, role: 'donor' | 'requester') => (
    <article key={req.id} className="rounded-2xl bg-white border border-[#E2E7EB] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <p className="text-xs text-[#52606D]">
            {req.urgency} · {req.recipientType} · {req.status}
          </p>
          <h3 className="font-serif text-xl font-medium text-[#0F1B24]">
            {req.listingName}{' '}
            <span className="font-mono text-sm text-[#52606D]">({req.listingStrength})</span>
          </h3>
          <p className="text-sm text-[#52606D]">
            {role === 'donor' ? `From: ${req.recipientName}` : `Requested for: ${req.recipientName}`} ·{' '}
            <span className="font-mono tabular-nums text-[#0F1B24]">
              {req.quantityRequested} {req.unitLabel}
            </span>
          </p>
        </div>

        {req.pickupCode && (
          <button
            type="button"
            onClick={() => {
              void copyCode(req.pickupCode || '');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DCE2] bg-[#F7F8F9] font-mono text-xs font-medium text-[#0F1B24] hover:border-[#0F5C4D] cursor-pointer"
          >
            {copiedCode === req.pickupCode ? <Check className="w-3.5 h-3.5 text-[#0F5C4D]" /> : <Copy className="w-3.5 h-3.5 text-[#52606D]" />}
            {req.pickupCode}
          </button>
        )}
      </div>

      <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#F0F3F5] text-xs">
        <div>
          <dt className="text-[#52606D]">Handoff / Dispatch</dt>
          <dd className="text-[#0F1B24] font-medium mt-0.5">{req.handoffMethod || 'Hospital Pickup'}</dd>
        </div>
        <div>
          <dt className="text-[#52606D]">Preferred Slot</dt>
          <dd className="text-[#0F1B24] font-mono tabular-nums mt-0.5">
            {req.preferredPickupDate || 'Flexible'} {req.preferredPickupSlot ? `· ${req.preferredPickupSlot}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-[#52606D]">Contact (private)</dt>
          <dd className="text-[#0F1B24] mt-0.5 break-all">{req.contactInfo}</dd>
        </div>
        <div>
          <dt className="text-[#52606D]">Rx Verification</dt>
          <dd className="text-[#0E5A49] font-medium mt-0.5">{req.rxVerificationStatus || 'Not Provided'}</dd>
        </div>
      </dl>

      {req.pickupLocationNote && (
        <p className="text-xs font-medium text-[#0E5A49] bg-[#EEF6F3] rounded-xl px-3.5 py-2">
          Dispatch note: {req.pickupLocationNote}
        </p>
      )}

      <p className="text-xs text-[#52606D] leading-relaxed">{req.reason}</p>
      {req.rxSummary && <p className="text-xs text-[#52606D] italic">Rx note: {req.rxSummary}</p>}
      {reqAudits[req.id] && (
        <div
          className={`rounded-xl p-3 text-xs space-y-1 ${
            reqAudits[req.id].level === 'flagged'
              ? 'bg-red-50 text-red-900'
              : reqAudits[req.id].level === 'watch'
              ? 'bg-amber-50 text-amber-900'
              : 'bg-[#EEF4F2] text-[#0F5C4D]'
          }`}
        >
          <p className="font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Audit ({reqAudits[req.id].level}): {reqAudits[req.id].summary}
          </p>
          {reqAudits[req.id].flags.length > 0 && (
            <ul className="list-disc list-inside space-y-0.5">
              {reqAudits[req.id].flags.map((flag, i) => (
                <li key={i}>{flag}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        {role === 'donor' && (
          <button
            type="button"
            disabled={auditingReqId === req.id}
            onClick={() => {
              void handleAuditRequest(req);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#52606D] hover:text-[#0F5C4D] hover:border-[#0F5C4D] cursor-pointer"
          >
            {auditingReqId === req.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Audit
          </button>
        )}
        {role === 'donor' && req.status === 'Pending Review' && (
          <>
            <button
              type="button"
              disabled={busyId === req.id}
              onClick={() => {
                void handleUpdateRequestStatus(req.id, 'Declined');
              }}
              className="px-3.5 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={busyId === req.id}
              onClick={() => {
                void handleApprove(req);
              }}
              className="px-4 py-2 rounded-lg bg-[#0F5C4D] text-white text-xs font-semibold hover:bg-[#0B463B] cursor-pointer"
            >
              Approve &amp; Reserve Stock
            </button>
          </>
        )}
        {role === 'donor' && req.status === 'Approved' && (
          <button
            type="button"
            disabled={busyId === req.id}
            onClick={() => {
              void handleUpdateRequestStatus(req.id, 'Handed Off');
            }}
            className="px-4 py-2 rounded-lg bg-[#0F5C4D] text-white text-xs font-semibold hover:bg-[#0B463B] cursor-pointer"
          >
            Mark Handed Off
          </button>
        )}
        {role === 'requester' && req.status === 'Pending Review' && (
          <button
            type="button"
            disabled={busyId === req.id}
            onClick={() => {
              void handleUpdateRequestStatus(req.id, 'Declined');
            }}
            className="px-3.5 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
          >
            Cancel Request
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="space-y-0">
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 pb-8 bg-gradient-to-b from-[#FFF8EB] via-[#FFFBF2] to-[#F7F8F9] border-b border-[#F7E5C0]">
        <div className="max-w-5xl mx-auto space-y-4">
          <p className="text-xs sm:text-sm font-semibold text-[#B45309]">
            Private Allocation Queue · Atomic Stock Deduction
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#0F1B24] tracking-tight">
            Requests &amp; My Lots
          </h1>
          <p className="text-sm sm:text-base text-[#52606D] max-w-2xl">
            Coordinate free hospital, ambulance, and courier pickups with pickup confirmation codes (<span className="font-mono">MB-XXXX</span>).
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTab('incoming')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'incoming'
                  ? 'bg-[#B45309] border-[#B45309] text-white shadow-xs'
                  : 'bg-white border-[#FCE1A6] text-[#B45309] hover:bg-[#FFF8EB]'
              }`}
            >
              Incoming ({incomingRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('outgoing')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'outgoing'
                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-xs'
                  : 'bg-white border-[#C7DCFD] text-[#1D4ED8] hover:bg-[#EFF5FF]'
              }`}
            >
              My Requests ({outgoingRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('listings')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'listings'
                  ? 'bg-[#0E5A49] border-[#0E5A49] text-white shadow-xs'
                  : 'bg-white border-[#CFE5DC] text-[#0E5A49] hover:bg-[#EEF6F3]'
              }`}
            >
              My Donated Lots ({myListings.length})
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {actionError && <p className="text-xs text-red-700 font-medium">{actionError}</p>}

      {tab === 'incoming' && (
        <div className="space-y-4">
          {incomingRequests.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E2E7EB] p-10 text-center text-sm text-[#52606D]">
              No incoming requests for your donated medicine lots yet.
            </div>
          ) : (
            incomingRequests.map((req) => renderRequestCard(req, 'donor'))
          )}
        </div>
      )}

      {tab === 'outgoing' && (
        <div className="space-y-4">
          {outgoingRequests.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E2E7EB] p-10 text-center text-sm text-[#52606D]">
              You have not requested any donated medicines yet. Browse the catalog to place a free request.
            </div>
          ) : (
            outgoingRequests.map((req) => renderRequestCard(req, 'requester'))
          )}
        </div>
      )}

      {tab === 'listings' && (
        <div className="space-y-3">
          {myListings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E2E7EB] p-10 text-center text-sm text-[#52606D]">
              You have not published any live medicine lots yet.
            </div>
          ) : (
            myListings.map((lot) => (
              <div
                key={lot.id}
                className="rounded-2xl bg-white border border-[#E2E7EB] p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div>
                  <p className="text-xs text-[#52606D]">
                    {lot.status} · Lot {lot.lotNumber} · Exp {formatExpiryLabel(lot.expiryDate)}
                  </p>
                  <h3 className="font-serif text-lg font-medium text-[#0F1B24]">
                    {lot.name} ({lot.strength})
                  </h3>
                  <p className="text-xs font-mono tabular-nums text-[#0F5C4D]">
                    {lot.quantityAvailable} / {lot.quantityPurchased} {lot.unitLabel} remaining
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {lot.status !== 'Fully Allocated' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === lot.id}
                        onClick={() => startEditLot(lot)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId === lot.id}
                        onClick={() => {
                          void handleTogglePause(lot);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
                      >
                        {lot.status === 'Paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {lot.status === 'Paused' ? 'Resume' : 'Pause'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busyId === lot.id}
                    onClick={() => {
                      void handleDeleteListing(lot.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {editingLot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSaveLotEdit}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-2xl bg-white border border-[#E2E7EB] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E7EB] pb-3">
              <div>
                <p className="text-xs text-[#52606D]">Edit Pickup &amp; Storage Details</p>
                <h2 className="font-serif text-xl font-medium text-[#0F1B24]">
                  {editingLot.name} ({editingLot.strength})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingLot(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#52606D] hover:bg-[#F7F8F9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F1B24] mb-1">City *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F1B24] mb-1">Storage Condition</label>
                <select
                  value={editStorage}
                  onChange={(e) => setEditStorage(e.target.value as StorageCondition)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0F5C4D]"
                >
                  {STORAGE_CONDITIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#0F1B24] mb-1">Pickup Window</label>
                <input
                  type="text"
                  maxLength={120}
                  value={editPickupWindow}
                  onChange={(e) => setEditPickupWindow(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-[#0F1B24]">Pickup location address</label>
                  <span className="font-mono text-[11px] text-[#6B7785] tabular-nums">{editPickupAddress.length}/200</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={editPickupAddress}
                  onChange={(e) => setEditPickupAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="Street address, building/gate, hospital bay, or pharmacy hub counter..."
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#0F1B24] mb-2">Handoff Options</p>
              <div className="flex flex-wrap gap-2">
                {HANDOFF_METHODS.map((method) => {
                  const selected = editHandoffOptions.includes(method);
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => toggleEditHandoff(method)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        selected
                          ? 'border-[#0F5C4D] bg-[#0F5C4D] text-white'
                          : 'border-[#D4DCE2] bg-white text-[#52606D]'
                      }`}
                    >
                      {method}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#0F1B24] mb-1">Notes</label>
              <textarea
                rows={3}
                maxLength={1000}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0F5C4D]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLot(null)}
                className="px-4 py-2 rounded-lg border border-[#D4DCE2] text-xs font-medium text-[#0F1B24] hover:bg-[#F7F8F9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingLot.id}
                className="px-4 py-2 rounded-lg bg-[#0F5C4D] text-white text-xs font-semibold hover:bg-[#0B463B] disabled:opacity-50 cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </div>
  );
};
