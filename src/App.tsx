import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where, type DocumentData, type Timestamp } from 'firebase/firestore';
import { CheckCircle2, X } from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from './firebase';
import type { AppView, DonationRequest, MedicineListing } from './types';
import { getSampleCatalogListings } from './data/partners';
import { Header } from './components/Header';
import { MobileNav } from './components/MobileNav';
import { BrowseView } from './components/BrowseView';
import { ScanDonateView } from './components/ScanDonateView';
import { RequestsView } from './components/RequestsView';
import { PartnersView } from './components/PartnersView';
import { PolicyView } from './components/PolicyView';
import { ListingDetailModal } from './components/ListingDetailModal';
import { RequestModal } from './components/RequestModal';
import { OfflineBanner } from './components/PWAInstallButton';

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function mapListing(id: string, data: DocumentData): MedicineListing {
  return {
    id,
    name: String(data.name || ''),
    genericName: String(data.genericName || ''),
    salts: typeof data.salts === 'string' ? data.salts : undefined,
    strength: String(data.strength || ''),
    form: data.form,
    category: data.category,
    originalIllness: String(data.originalIllness || ''),
    quantityPurchased: Number(data.quantityPurchased || 0),
    quantityAvailable: Number(data.quantityAvailable || 0),
    unitLabel: String(data.unitLabel || 'units'),
    expiryDate: String(data.expiryDate || ''),
    expiryTimestampMs: toMillis(data.expiryTimestamp),
    lotNumber: String(data.lotNumber || ''),
    manufacturer: String(data.manufacturer || ''),
    storage: data.storage,
    city: String(data.city || ''),
    pickupWindow: String(data.pickupWindow || ''),
    pickupAddress: typeof data.pickupAddress === 'string' ? data.pickupAddress : undefined,
    handoffOptions: Array.isArray(data.handoffOptions) ? data.handoffOptions : undefined,
    donorName: String(data.donorName || ''),
    donorType: data.donorType,
    donorUid: String(data.donorUid || ''),
    preferredRecipient: data.preferredRecipient,
    prescriptionRequired: Boolean(data.prescriptionRequired),
    sealedConfirmed: Boolean(data.sealedConfirmed),
    storageConfirmed: Boolean(data.storageConfirmed),
    labelLegibleConfirmed: Boolean(data.labelLegibleConfirmed),
    notes: String(data.notes || ''),
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
    ocrScanned: Boolean(data.ocrScanned),
    ocrExtractedExpiry: typeof data.ocrExtractedExpiry === 'string' ? data.ocrExtractedExpiry : undefined,
    anomalyLevel: data.anomalyLevel,
    anomalyFlags: Array.isArray(data.anomalyFlags) ? data.anomalyFlags : undefined,
    status: data.status || 'Available',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapRequest(id: string, data: DocumentData): DonationRequest {
  return {
    id,
    listingId: String(data.listingId || ''),
    donorUid: String(data.donorUid || ''),
    requesterUid: String(data.requesterUid || ''),
    listingName: String(data.listingName || ''),
    listingStrength: String(data.listingStrength || ''),
    unitLabel: String(data.unitLabel || 'units'),
    quantityRequested: Number(data.quantityRequested || 1),
    recipientName: String(data.recipientName || ''),
    recipientType: data.recipientType,
    organizationId: String(data.organizationId || ''),
    contactInfo: String(data.contactInfo || ''),
    urgency: data.urgency,
    reason: String(data.reason || ''),
    handoffMethod: data.handoffMethod,
    preferredPickupDate: typeof data.preferredPickupDate === 'string' ? data.preferredPickupDate : undefined,
    preferredPickupSlot: typeof data.preferredPickupSlot === 'string' ? data.preferredPickupSlot : undefined,
    pickupLocationNote: typeof data.pickupLocationNote === 'string' ? data.pickupLocationNote : undefined,
    pickupCode: typeof data.pickupCode === 'string' ? data.pickupCode : undefined,
    rxVerificationStatus: data.rxVerificationStatus,
    rxSummary: typeof data.rxSummary === 'string' ? data.rxSummary : undefined,
    anomalyLevel: data.anomalyLevel,
    anomalyFlags: Array.isArray(data.anomalyFlags) ? data.anomalyFlags : undefined,
    status: data.status || 'Pending Review',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('browse');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [publicListings, setPublicListings] = useState<MedicineListing[]>([]);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [myListings, setMyListings] = useState<MedicineListing[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<DonationRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<DonationRequest[]>([]);

  const [detailListing, setDetailListing] = useState<MedicineListing | null>(null);
  const [requestListing, setRequestListing] = useState<MedicineListing | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const sampleListings = useMemo(() => getSampleCatalogListings(), []);
  const displayListings = publicListings.length > 0 ? publicListings : sampleListings;
  const isShowingSample = publicListings.length === 0;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Public catalog listener (zero PII)
  useEffect(() => {
    if (!authReady) return;
    const q = query(
      collection(db, 'listings'),
      where('status', 'in', ['Available', 'Fully Allocated']),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPublicListings(snap.docs.map((d) => mapListing(d.id, d.data())));
        setListingsLoading(false);
      },
      (err) => {
        setListingsLoading(false);
        console.warn('Public catalog listener error:', err.message);
      }
    );
    return unsub;
  }, [authReady]);

  // Authenticated private queues
  const uid = user?.uid;
  const emailVerified = Boolean(user?.emailVerified);

  useEffect(() => {
    if (!authReady || !uid) {
      setMyListings([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      return;
    }

    const myListingsQ = query(collection(db, 'listings'), where('donorUid', '==', uid), limit(50));
    const unsubMyListings = onSnapshot(
      myListingsQ,
      (snap) => {
        setMyListings(snap.docs.map((d) => mapListing(d.id, d.data())));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'listings');
        } catch {
          showToast('Unable to load your donated lots right now.');
        }
      }
    );

    if (!emailVerified) {
      return () => {
        unsubMyListings();
      };
    }

    const incomingQ = query(collection(db, 'donationRequests'), where('donorUid', '==', uid), limit(50));
    const outgoingQ = query(collection(db, 'donationRequests'), where('requesterUid', '==', uid), limit(50));

    const unsubIncoming = onSnapshot(
      incomingQ,
      (snap) => {
        setIncomingRequests(
          snap.docs.map((d) => mapRequest(d.id, d.data())).sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'donationRequests');
        } catch {
          showToast('Unable to load incoming requests right now.');
        }
      }
    );

    const unsubOutgoing = onSnapshot(
      outgoingQ,
      (snap) => {
        setOutgoingRequests(
          snap.docs.map((d) => mapRequest(d.id, d.data())).sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'donationRequests');
        } catch {
          showToast('Unable to load your submitted requests right now.');
        }
      }
    );

    return () => {
      unsubMyListings();
      unsubIncoming();
      unsubOutgoing();
    };
  }, [authReady, uid, emailVerified]);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to MediBridge.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled.';
      showToast(msg);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Signed out.');
  };

  const pendingIncomingCount = incomingRequests.filter((r) => r.status === 'Pending Review').length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F9] text-[#0F1B24]">
      <Header
        activeView={activeView}
        onNavigate={setActiveView}
        user={user}
        onSignIn={() => {
          void handleSignIn();
        }}
        onSignOut={() => {
          void handleSignOut();
        }}
        pendingCount={pendingIncomingCount}
      />

      <main className="flex-1 w-full pb-24 md:pb-12">
        {activeView === 'browse' && (
          <BrowseView
            listings={displayListings}
            loading={listingsLoading}
            isShowingSample={isShowingSample}
            onSelectListing={setDetailListing}
            onGoDonate={() => setActiveView('donate')}
            onNavigate={setActiveView}
          />
        )}

        {activeView === 'donate' && (
          <ScanDonateView
            user={user}
            onRequireSignIn={() => {
              void handleSignIn();
            }}
            onListingCreated={() => {
              setActiveView('browse');
              showToast('Donation lot published to the live FEFO catalog.');
            }}
          />
        )}

        {activeView === 'requests' && (
          <RequestsView
            user={user}
            onRequireSignIn={() => {
              void handleSignIn();
            }}
            incomingRequests={incomingRequests}
            outgoingRequests={outgoingRequests}
            myListings={myListings}
            allListings={publicListings}
          />
        )}

        {activeView === 'partners' && <PartnersView />}

        {activeView === 'policy' && <PolicyView />}
      </main>

      <footer className="hidden md:block border-t border-[#E2E7EB] bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-6 flex items-center justify-between gap-4 text-xs text-[#52606D]">
          <span>MediBridge — Everybody gets it free · Hospital, ambulance &amp; courier pickup</span>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setActiveView('browse')} className="hover:text-[#0F1B24] cursor-pointer">
              Browse
            </button>
            <button type="button" onClick={() => setActiveView('partners')} className="hover:text-[#0F1B24] cursor-pointer">
              Partners
            </button>
            <button type="button" onClick={() => setActiveView('policy')} className="hover:text-[#0F1B24] cursor-pointer">
              Safety Policy
            </button>
          </div>
        </div>
      </footer>

      <MobileNav
        activeView={activeView}
        onNavigate={setActiveView}
        pendingCount={pendingIncomingCount}
      />

      <ListingDetailModal
        listing={detailListing}
        currentUid={user?.uid}
        onClose={() => setDetailListing(null)}
        onRequest={(listing) => {
          setDetailListing(null);
          setRequestListing(listing);
        }}
      />

      <RequestModal
        key={requestListing?.id || 'closed'}
        listing={requestListing}
        user={user}
        onRequireSignIn={() => {
          void handleSignIn();
        }}
        onClose={() => setRequestListing(null)}
        onSuccess={(pickupCode) => {
          setRequestListing(null);
          setActiveView('requests');
          showToast(`Free request submitted. Pickup code: ${pickupCode}`);
        }}
      />

      <OfflineBanner />

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 max-w-sm rounded-xl bg-[#0F1B24] text-white px-4 py-3 text-xs font-medium shadow-lg flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#A7E3D5] shrink-0" />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
