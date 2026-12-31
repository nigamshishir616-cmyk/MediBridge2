import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { AlertTriangle, Camera, CheckCircle2, Loader2, ScanLine, ShieldCheck, Upload, Video, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { createWorker } from 'tesseract.js';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DONOR_TYPES,
  DOSAGE_FORMS,
  HANDOFF_METHODS,
  MEDICINE_CATEGORIES,
  PREFERRED_RECIPIENTS,
  STORAGE_CONDITIONS,
  type DonorType,
  type DosageForm,
  type HandoffMethod,
  type MedicineCategory,
  type PreferredRecipient,
  type StorageCondition,
} from '../types';
import {
  evaluateListingAnomalies,
  formatExpiryLabel,
  getDaysUntilExpiry,
  getDefaultFutureExpiryIso,
  getMonthsUntilExpiry,
  isEligibleShelfLife,
  isNonNativeImageFile,
  readFileAsDataUrl,
} from '../utils/medicine';

interface ScanDonateViewProps {
  user: User | null;
  onRequireSignIn: () => void;
  onListingCreated: () => void;
}

export const ScanDonateView: React.FC<ScanDonateViewProps> = ({
  user,
  onRequireSignIn,
  onListingCreated,
}) => {
  const [name, setName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [salts, setSalts] = useState('');
  const [strength, setStrength] = useState('');
  const [form, setForm] = useState<DosageForm>('Tablets');
  const [category, setCategory] = useState<MedicineCategory>('Chronic Care');
  const [originalIllness, setOriginalIllness] = useState('');
  const [quantityPurchased, setQuantityPurchased] = useState(200);
  const [quantityAvailable, setQuantityAvailable] = useState(120);
  const [unitLabel, setUnitLabel] = useState('tablets');
  const [expiryDate, setExpiryDate] = useState(getDefaultFutureExpiryIso(10));
  const [lotNumber, setLotNumber] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [storage, setStorage] = useState<StorageCondition>('Room Temperature (15–25°C)');
  const [city, setCity] = useState('');
  const [pickupWindow, setPickupWindow] = useState('Mon–Fri · 09:00 AM – 05:00 PM');
  const [pickupAddress, setPickupAddress] = useState('');
  const [handoffOptions, setHandoffOptions] = useState<HandoffMethod[]>(['Community Pharmacy Hub', 'Hospital Pickup']);
  const [donorName, setDonorName] = useState(user?.displayName || '');
  const [donorType, setDonorType] = useState<DonorType>('Individual');
  const [preferredRecipient, setPreferredRecipient] = useState<PreferredRecipient>('Anyone in Need');
  const [prescriptionRequired, setPrescriptionRequired] = useState(true);
  const [notes, setNotes] = useState('');

  // Safety attestations
  const [sealedConfirmed, setSealedConfirmed] = useState(false);
  const [storageConfirmed, setStorageConfirmed] = useState(false);
  const [labelLegibleConfirmed, setLabelLegibleConfirmed] = useState(false);

  // OCR & Camera state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrMode, setOcrMode] = useState<'gemini' | 'tesseract'>('gemini');
  const [scanning, setScanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const [scanError, setScanError] = useState('');
  const [ocrScanned, setOcrScanned] = useState(false);
  const [ocrExtractedExpiry, setOcrExtractedExpiry] = useState('');
  const [tamperWarning, setTamperWarning] = useState(false);
  const [controlledWarning, setControlledWarning] = useState(false);
  const [scanExpiryMissing, setScanExpiryMissing] = useState(false);
  const [scanRejectionReasons, setScanRejectionReasons] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditResult, setAuditResult] = useState<{ level: 'clean' | 'watch' | 'flagged'; flags: string[]; summary: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setCameraStarting(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (user?.displayName) {
      setDonorName((prev) => prev || user.displayName || '');
    }
  }, [user?.displayName]);

  const anomaly = useMemo(
    () =>
      evaluateListingAnomalies({
        name,
        genericName,
        salts,
        lotNumber,
        expiryDate,
        quantityPurchased: Number(quantityPurchased) || 0,
        quantityAvailable: Number(quantityAvailable) || 0,
        storage,
        ocrScanned,
        ocrExtractedExpiry,
      }),
    [name, genericName, salts, lotNumber, expiryDate, quantityPurchased, quantityAvailable, storage, ocrScanned, ocrExtractedExpiry]
  );

  // Live eligibility verdict (shown clearly after scanning & while editing expiry/name)
  const eligibilityVerdict = useMemo(() => {
    const reasons: string[] = [];
    let status: 'allowed' | 'rejected' | 'needs_review' = 'allowed';

    const hasControlledKeyword = anomaly.flags.some((f) => f.toLowerCase().includes('controlled substance'));
    if (controlledWarning || hasControlledKeyword) {
      status = 'rejected';
      reasons.push('Controlled or restricted substance detected — prohibited from community donation.');
    }
    if (tamperWarning) {
      status = 'rejected';
      reasons.push('Packaging flagged as opened, tampered, damaged, or not a valid sealed medicine label.');
    }

    const days = getDaysUntilExpiry(expiryDate);
    const months = getMonthsUntilExpiry(expiryDate);
    const hasValidFormat = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(expiryDate);

    if (scanExpiryMissing || !hasValidFormat) {
      if (status === 'allowed') status = 'needs_review';
      reasons.push('Expiry date could not be read from the photo. Upload a clearer shot of the EXP date or enter it manually.');
    } else if (days < 0) {
      status = 'rejected';
      reasons.push(`Not allowed: this medicine expired ${Math.abs(days)} days ago (${formatExpiryLabel(expiryDate)}).`);
    } else if (days < 180) {
      status = 'rejected';
      reasons.push(
        `Not allowed: expires in ${days} days (~${months} mo, ${formatExpiryLabel(expiryDate)}). MediBridge requires at least 180 days (6 months) remaining validity.`
      );
    }

    return {
      status,
      days: hasValidFormat ? days : null,
      months: hasValidFormat ? months : null,
      tier: !hasValidFormat ? 'unknown' : days < 0 ? 'expired' : days < 180 ? 'short' : days <= 365 ? 'fefo' : 'long',
      reasons,
    };
  }, [anomaly.flags, controlledWarning, tamperWarning, expiryDate, scanExpiryMissing]);

  const safePurchased = Math.max(1, Number(quantityPurchased) || 1);
  const safeAvailable = Math.min(safePurchased, Math.max(1, Number(quantityAvailable) || 1));
  const donatedPercent = Math.round((safeAvailable / safePurchased) * 100);

  const scrollToStep = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleHandoff = (method: HandoffMethod) => {
    setHandoffOptions((prev) => {
      if (prev.includes(method)) {
        return prev.length === 1 ? prev : prev.filter((m) => m !== method);
      }
      return [...prev, method];
    });
  };

  const runGeminiScan = async (file: File) => {
    const dataUrl = await readFileAsDataUrl(file);
    if (!isNonNativeImageFile(file) && file.type.startsWith('image/')) {
      setPreviewUrl(dataUrl);
    } else {
      setPreviewUrl(null);
    }

    const resp = await fetch('/api/ocr/package', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataUrl,
        fileName: file.name,
        mimeType: file.type,
      }),
    });
    const json = await resp.json();
    if (!resp.ok || !json.ok) {
      throw new Error(json.error || 'Gemini OCR packaging scan failed.');
    }

    if (json.previewDataUrl) {
      setPreviewUrl(json.previewDataUrl);
    }

    const ex = json.extracted || {};
    if (ex.name) setName(String(ex.name));
    if (ex.genericName) setGenericName(String(ex.genericName));
    if (ex.salts) setSalts(String(ex.salts));
    if (ex.strength) setStrength(String(ex.strength));
    if (ex.form && DOSAGE_FORMS.includes(ex.form)) setForm(ex.form);
    if (ex.category && MEDICINE_CATEGORIES.includes(ex.category)) setCategory(ex.category);
    if (ex.originalIllness) setOriginalIllness(String(ex.originalIllness));
    if (ex.lotNumber) setLotNumber(String(ex.lotNumber));
    if (ex.manufacturer) setManufacturer(String(ex.manufacturer));
    if (ex.storage && STORAGE_CONDITIONS.includes(ex.storage)) setStorage(ex.storage);
    if (typeof ex.prescriptionRequired === 'boolean') setPrescriptionRequired(ex.prescriptionRequired);
    if (ex.expiryDate && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(ex.expiryDate)) {
      setExpiryDate(ex.expiryDate);
      setOcrExtractedExpiry(ex.expiryDate);
      setScanExpiryMissing(false);
    } else {
      setOcrExtractedExpiry('');
      setScanExpiryMissing(true);
    }
    if (ex.notes) {
      setNotes((prev) => (prev ? `${prev}\n${ex.notes}` : String(ex.notes)));
    }
    setTamperWarning(Boolean(ex.tamperWarning));
    setControlledWarning(Boolean(ex.controlledSubstanceWarning));
    setOcrScanned(true);

    const serverElig = json.eligibility as
      | { status?: 'allowed' | 'rejected' | 'needs_review'; daysUntilExpiry?: number | null; monthsUntilExpiry?: number | null; reasons?: string[] }
      | undefined;

    if (serverElig?.status === 'rejected') {
      const reasons = Array.isArray(serverElig.reasons) && serverElig.reasons.length > 0
        ? serverElig.reasons
        : ['This medicine does not meet MediBridge safety and 6-month minimum validity rules.'];
      setScanRejectionReasons(reasons);
      setScanError(`NOT ALLOWED FOR DONATION: ${reasons[0]}`);
      setScanMessage('');
    } else if (serverElig?.status === 'needs_review') {
      setScanRejectionReasons([]);
      setScanError('');
      setScanMessage(
        `Scan completed (${ex.confidence || 'Medium'} confidence), but the expiry date could not be confirmed. Enter the printed EXP date below to verify if this medicine is allowed.`
      );
    } else {
      setScanRejectionReasons([]);
      setScanError('');
      const daysTxt =
        typeof serverElig?.daysUntilExpiry === 'number'
          ? ` · ${serverElig.daysUntilExpiry} days (~${serverElig.monthsUntilExpiry} mo) remaining`
          : '';
      setScanMessage(
        `VALID & ALLOWED FOR DONATION (${ex.confidence || 'Medium'} confidence${
          json.convertedFrom ? `, normalized from ${json.convertedFrom}` : ''
        })${daysTxt}. Verify every printed field before publishing.`
      );
    }
  };

  const runTesseractScan = async (file: File) => {
    const dataUrl = await readFileAsDataUrl(file);
    setPreviewUrl(dataUrl);
    const worker = await createWorker('eng');
    try {
      const { data } = await worker.recognize(dataUrl);
      const text = data.text || '';
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 2);

      if (lines[0] && !name) setName(lines[0].slice(0, 80));
      const mgMatch = text.match(/\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu|%))\b/i);
      if (mgMatch) setStrength(mgMatch[1]);
      const lotMatch = text.match(/\b(?:LOT|BATCH|B\.?\s*NO\.?)[:\s#-]*([A-Z0-9-]{4,20})\b/i);
      if (lotMatch) setLotNumber(lotMatch[1]);
      const expMatch = text.match(/\b(?:EXP|EXPIRY|USE\s*BY|BEST\s*BEFORE)[:\s.-]*(\d{1,2})[/\-.\s](\d{2,4})\b/i);
      let foundExpiry = '';
      if (expMatch) {
        const month = Number(expMatch[1]);
        let year = Number(expMatch[2]);
        if (year < 100) year += 2000;
        if (month >= 1 && month <= 12 && year >= 2020 && year <= 2045) {
          foundExpiry = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
          setExpiryDate(foundExpiry);
          setOcrExtractedExpiry(foundExpiry);
          setScanExpiryMissing(false);
        }
      }
      setOcrScanned(true);
      setTamperWarning(false);
      setControlledWarning(false);

      if (!foundExpiry) {
        setOcrExtractedExpiry('');
        setScanExpiryMissing(true);
        setScanRejectionReasons([]);
        setScanError('');
        setScanMessage('On-device scan finished, but could not detect the expiry date. Please enter the printed EXP date below to check eligibility.');
      } else {
        const d = getDaysUntilExpiry(foundExpiry);
        const m = getMonthsUntilExpiry(foundExpiry);
        if (d < 0) {
          const reason = `Not allowed: this medicine expired ${Math.abs(d)} days ago (${formatExpiryLabel(foundExpiry)}).`;
          setScanRejectionReasons([reason]);
          setScanError(`NOT ALLOWED FOR DONATION: ${reason}`);
          setScanMessage('');
        } else if (d < 180) {
          const reason = `Not allowed: expires in ${d} days (~${m} mo, ${formatExpiryLabel(foundExpiry)}). MediBridge requires at least 180 days (6 months) remaining validity.`;
          setScanRejectionReasons([reason]);
          setScanError(`NOT ALLOWED FOR DONATION: ${reason}`);
          setScanMessage('');
        } else {
          setScanRejectionReasons([]);
          setScanError('');
          setScanMessage(`VALID & ALLOWED FOR DONATION · Expires ${formatExpiryLabel(foundExpiry)} (${d} days / ~${m} mo remaining). Double-check extracted fields below.`);
        }
      }
    } finally {
      await worker.terminate();
    }
  };

  const scanFile = async (file: File) => {
    setScanError('');
    setScanMessage('');
    setTamperWarning(false);
    setControlledWarning(false);
    setScanExpiryMissing(false);
    setScanRejectionReasons([]);
    setScanning(true);
    try {
      if (ocrMode === 'tesseract' && !isNonNativeImageFile(file) && file.type.startsWith('image/')) {
        await runTesseractScan(file);
      } else {
        await runGeminiScan(file);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Packaging scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await scanFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void scanFile(file);
    }
  };

  const startCamera = async () => {
    setScanError('');
    setScanMessage('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setScanError('Live camera is unavailable in this browser. Use "Take Photo" or "Upload File" instead.');
      return;
    }
    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Camera permission was denied.';
      setScanError(`Could not open live camera (${msg}). You can use "Take Photo" or "Upload File" instead.`);
      stopCamera();
    } finally {
      setCameraStarting(false);
    }
  };

  const captureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setScanError('Camera feed is not ready yet. Please wait a second and tap Capture again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setScanError('Could not capture image frame.');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      setScanError('Failed to encode captured photo.');
      return;
    }
    const file = new File([blob], `medi-scan-${Date.now()}.jpg`, { type: 'image/jpeg' });
    await scanFile(file);
  };

  const runSafetyAudit = async () => {
    setAuditError('');
    setAuditResult(null);
    setAuditing(true);
    try {
      const resp = await fetch('/api/audit/anomaly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'listing',
          name,
          genericName,
          salts,
          strength,
          form,
          category,
          lotNumber,
          expiryDate,
          quantityPurchased: safePurchased,
          quantityAvailable: safeAvailable,
          storage,
          prescriptionRequired,
          ocrScanned,
          ocrExtractedExpiry,
          ruleFlags: anomaly.flags,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Safety audit unavailable.');
      }
      setAuditResult({
        level: json.level === 'flagged' ? 'flagged' : json.level === 'watch' ? 'watch' : 'clean',
        flags: Array.isArray(json.flags) ? json.flags.map(String) : [],
        summary: String(json.summary || ''),
      });
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Safety audit failed.');
    } finally {
      setAuditing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!user.emailVerified) {
      setSubmitError('Please sign in with a verified Google account to donate a medicine lot.');
      return;
    }
    if (eligibilityVerdict.status === 'rejected') {
      setSubmitError(eligibilityVerdict.reasons[0] || 'This medicine is not allowed for donation on MediBridge.');
      return;
    }
    if (scanExpiryMissing || !isEligibleShelfLife(expiryDate)) {
      setSubmitError('Only unopened medicines with at least 180 days (6+ months) remaining validity can be listed.');
      return;
    }
    if (!sealedConfirmed || !storageConfirmed || !labelLegibleConfirmed) {
      setSubmitError('All three safety attestations must be checked before publishing a donation.');
      return;
    }

    const qPurchased = Math.floor(Number(quantityPurchased));
    const qAvailable = Math.floor(Number(quantityAvailable));
    if (qPurchased < 1 || qAvailable < 1 || qAvailable > qPurchased) {
      setSubmitError('Available quantity must be between 1 and the purchased bulk quantity.');
      return;
    }

    setSubmitting(true);
    try {
      const expiryMs = new Date(`${expiryDate}T23:59:59Z`).getTime();
      await addDoc(collection(db, 'listings'), {
        name: name.trim().slice(0, 140),
        genericName: (genericName.trim() || name.trim()).slice(0, 160),
        salts: salts.trim().slice(0, 260),
        strength: strength.trim().slice(0, 60),
        form,
        category,
        originalIllness: (originalIllness.trim() || 'Unused bulk surplus').slice(0, 200),
        quantityPurchased: qPurchased,
        quantityAvailable: qAvailable,
        unitLabel: unitLabel.trim().slice(0, 30) || 'tablets',
        expiryDate,
        expiryTimestamp: Timestamp.fromMillis(expiryMs),
        lotNumber: lotNumber.trim().slice(0, 60),
        manufacturer: manufacturer.trim().slice(0, 120),
        storage,
        city: city.trim().slice(0, 100),
        pickupWindow: pickupWindow.trim().slice(0, 120),
        pickupAddress: pickupAddress.trim().slice(0, 200),
        handoffOptions,
        donorName: (donorName.trim() || user.displayName || 'Community Donor').slice(0, 100),
        donorType,
        donorUid: user.uid,
        preferredRecipient,
        prescriptionRequired,
        sealedConfirmed: true,
        storageConfirmed: true,
        labelLegibleConfirmed: true,
        notes: notes.trim().slice(0, 1000),
        ocrScanned,
        ocrExtractedExpiry: ocrExtractedExpiry.slice(0, 20),
        anomalyLevel:
          auditResult?.level === 'flagged' || anomaly.level === 'flagged'
            ? 'flagged'
            : auditResult?.level === 'watch' || anomaly.level === 'watch'
            ? 'watch'
            : 'clean',
        anomalyFlags: Array.from(new Set([...anomaly.flags, ...(auditResult?.flags || [])]))
          .slice(0, 10)
          .map((f) => f.slice(0, 240)),
        status: 'Available',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onListingCreated();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to publish donation lot.');
      try {
        handleFirestoreError(err, OperationType.CREATE, 'listings');
      } catch {
        // Structured error logged; displayed inline to the user
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-0">
      {/* Soft Gradient Header Band matching screenshot */}
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-10 pb-8 bg-gradient-to-b from-[#EAF7F4] via-[#F2F6FF] to-[#F7F8F9]">
        <div className="max-w-4xl mx-auto space-y-5">
          <div className="space-y-2.5">
            <p className="text-xs sm:text-sm font-medium text-[#0E5A49]">
              New Donation Listing · Everybody gets it free
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#0F1B24] tracking-tight leading-[1.08]">
              Scan &amp; list unused bulk medicine
            </h1>
            <p className="text-sm sm:text-base text-[#52606D] max-w-2xl leading-relaxed">
              Upload a clear photo or PDF of the box or blister strip to auto-extract medicine name, active salts, strength, lot number, and expiry date with OCR.
            </p>
          </div>

          {/* 4 Color-Coded Section Step Chips */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => scrollToStep('step-expiry')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFF8EB] border border-[#FCE1A6] text-[#B45309] text-xs font-semibold hover:bg-[#FEF0D4] transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#D97706]" />
              01 · Expiry &amp; Lot
            </button>
            <button
              type="button"
              onClick={() => scrollToStep('step-medicine')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EFF5FF] border border-[#C7DCFD] text-[#1D4ED8] text-xs font-semibold hover:bg-[#E1ECFF] transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#1D4ED8]" />
              02 · Medicine &amp; Qty
            </button>
            <button
              type="button"
              onClick={() => scrollToStep('step-pickup')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-xs font-semibold hover:bg-[#EAE5FF] transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#7C3AED]" />
              03 · Pickup Info
            </button>
            <button
              type="button"
              onClick={() => scrollToStep('step-safety')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EEF8F4] border border-[#CBE5DA] text-[#0E5A49] text-xs font-semibold hover:bg-[#DFF2EA] transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#0E5A49]" />
              04 · Safety Checks
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 space-y-6">
        {/* AI OCR Packaging Scanner Card matching screenshot */}
        <section
          id="ocr-scanner-card"
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`scroll-mt-24 rounded-3xl bg-white border p-6 sm:p-7 shadow-xs space-y-5 transition-colors ${
            dragOver ? 'border-[#0E5A49] bg-[#F1FAF7]' : 'border-[#DCE7E3]'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#0E5A49] text-white flex items-center justify-center shrink-0 shadow-xs">
                {scanning || cameraStarting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ScanLine className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1">
                <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#0F1B24]">
                  AI OCR Packaging Scanner
                </h2>
                <p className="text-sm text-[#52606D]">
                  Snap, upload, or drag any packaging photo or PDF to extract exact details.
                </p>
                <p className="font-mono text-[11px] text-[#6B7785] pt-0.5">
                  Supports JPG, PNG, WebP, HEIC, HEIF, AVIF, BMP, TIFF, GIF &amp; PDF
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0E5A49] text-white text-sm font-semibold hover:bg-[#0B4639] transition-colors whitespace-nowrap cursor-pointer shadow-xs">
                <Camera className="w-4 h-4" />
                Take Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={handleFileChange}
                  disabled={scanning}
                />
              </label>

              <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-[#D4DCE2] text-[#0F1B24] text-sm font-semibold hover:border-[#0E5A49] hover:text-[#0E5A49] transition-colors whitespace-nowrap cursor-pointer">
                <Upload className="w-4 h-4" />
                Upload File
                <input
                  type="file"
                  accept="image/*,.heic,.haik,.heif,.avif,.tif,.tiff,.bmp,.ico,.pdf"
                  className="sr-only"
                  onChange={handleFileChange}
                  disabled={scanning}
                />
              </label>
            </div>
          </div>

          {/* Secondary bar: Live camera viewfinder toggle + OCR engine switcher */}
          <div className="pt-4 border-t border-[#F0F3F5] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={scanning || cameraStarting}
              onClick={() => {
                if (cameraOpen) {
                  stopCamera();
                } else {
                  void startCamera();
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E5A49] hover:underline underline-offset-2 cursor-pointer disabled:opacity-50"
            >
              {cameraOpen ? <X className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
              {cameraOpen ? 'Close Live Camera' : 'Open Live Camera Viewfinder'}
            </button>

            <div className="inline-flex items-center p-1 rounded-xl bg-[#EEF2F5]">
              <button
                type="button"
                onClick={() => setOcrMode('gemini')}
                className={`px-3 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  ocrMode === 'gemini' ? 'bg-white text-[#0F1B24] shadow-xs' : 'text-[#52606D]'
                }`}
              >
                AI OCR (All Formats)
              </button>
              <button
                type="button"
                onClick={() => setOcrMode('tesseract')}
                className={`px-3 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                  ocrMode === 'tesseract' ? 'bg-white text-[#0F1B24] shadow-xs' : 'text-[#52606D]'
                }`}
              >
                On-Device Tesseract
              </button>
            </div>
          </div>

          {cameraOpen && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl bg-black border border-[#E2E7EB]">
                <video ref={videoRef} autoPlay playsInline muted className="w-full max-h-80 object-cover" />
                <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-white/60" />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 rounded-xl border border-[#D4DCE2] bg-white text-xs font-semibold text-[#0F1B24] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => {
                    void captureCameraFrame();
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0E5A49] text-white text-xs font-semibold hover:bg-[#0B4639] disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capture &amp; Scan Label
                </button>
              </div>
            </div>
          )}

          {/* Clear Eligibility Verdict Banner right inside the Scanner */}
          {ocrScanned && eligibilityVerdict.status === 'rejected' && (
            <div className="rounded-2xl bg-red-50 border border-red-200 text-red-900 p-4 space-y-1.5">
              <p className="text-sm font-semibold flex items-center gap-2 text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Not Allowed for Donation — Rejected
              </p>
              <ul className="list-disc list-inside text-xs space-y-1 text-red-800">
                {(eligibilityVerdict.reasons.length > 0 ? eligibilityVerdict.reasons : scanRejectionReasons).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {ocrScanned && eligibilityVerdict.status === 'allowed' && (
            <div className="rounded-2xl bg-[#EEF8F4] border border-[#CBE5DA] text-[#0E5A49] p-4 space-y-1">
              <p className="text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Valid &amp; Allowed for Free Donation
              </p>
              <p className="text-xs text-[#0E5A49]/90">
                {eligibilityVerdict.days !== null
                  ? `Expires ${formatExpiryLabel(expiryDate)} (${eligibilityVerdict.days} days / ~${eligibilityVerdict.months} months remaining · ${
                      eligibilityVerdict.tier === 'fefo' ? 'FEFO Priority Lot (6–11 mo)' : 'Long-dated Lot (12+ mo)'
                    }).`
                  : 'Meets 6+ month minimum validity.'}{' '}
                Verify every printed field below before publishing.
              </p>
            </div>
          )}

          {ocrScanned && eligibilityVerdict.status === 'needs_review' && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 p-4 space-y-1">
              <p className="text-sm font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Expiry Date Could Not Be Verified Yet
              </p>
              <p className="text-xs">{eligibilityVerdict.reasons[0] || scanMessage}</p>
            </div>
          )}

          {!ocrScanned && scanMessage && (
            <p className="text-xs text-[#0E5A49] font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {scanMessage}
            </p>
          )}
          {!ocrScanned && scanError && (
            <p className="text-xs text-red-700 font-medium flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {scanError}
            </p>
          )}
          {ocrScanned && scanError && eligibilityVerdict.status !== 'rejected' && (
            <p className="text-xs text-red-700 font-medium flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {scanError}
            </p>
          )}
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Scanned medicine package preview"
              className="max-h-56 rounded-2xl border border-[#E2E7EB] object-contain"
            />
          )}
        </section>

        {/* Multi-Card Numbered Form */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {!user && (
            <div className="rounded-2xl bg-[#EEF6F3] border border-[#CFE5DC] px-5 py-3.5 flex items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[#0E5A49] font-medium">
                Sign in with your verified Google account to publish this free donation lot.
              </p>
              <button
                type="button"
                onClick={onRequireSignIn}
                className="px-4 py-2 rounded-xl bg-[#0E5A49] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            </div>
          )}

          {/* 01. Expiry & Lot Card */}
          <section
            id="step-expiry"
            className="scroll-mt-24 rounded-3xl bg-white border border-[#E2E7EB] p-6 sm:p-7 space-y-5"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#0F1B24]">
              01. Expiry date &amp; lot details
            </h2>
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Expiry date (min 6 mo) *
                </label>
                <input
                  type="date"
                  required
                  value={expiryDate}
                  onChange={(e) => {
                    setExpiryDate(e.target.value);
                    setScanExpiryMissing(false);
                    setSubmitError('');
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-mono text-sm tabular-nums focus:outline-none ${
                    !scanExpiryMissing && eligibilityVerdict.days !== null && eligibilityVerdict.days < 180
                      ? 'border-red-500 bg-red-50/40 text-red-900 focus:border-red-600'
                      : 'border-[#D4DCE2] focus:border-[#0E5A49]'
                  }`}
                />
                {!scanExpiryMissing && eligibilityVerdict.days !== null && eligibilityVerdict.days < 180 ? (
                  <p className="text-[11px] font-semibold text-red-700 mt-1">
                    {eligibilityVerdict.days < 0
                      ? `Not allowed — expired ${Math.abs(eligibilityVerdict.days)} days ago.`
                      : `Not allowed — only ${eligibilityVerdict.days} days (~${eligibilityVerdict.months} mo) left (min 180 days).`}
                  </p>
                ) : scanExpiryMissing ? (
                  <p className="text-[11px] font-medium text-amber-700 mt-1">
                    Enter the printed EXP date from the box to verify eligibility.
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-[#0E5A49] mt-1">
                    Allowed · {eligibilityVerdict.days} days (~{eligibilityVerdict.months} mo) remaining
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Lot / batch number *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={lotNumber}
                  onChange={(e) => setLotNumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] font-mono text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., AMX-26K44"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Manufacturer
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Veritas Generics Co."
                />
              </div>
            </div>
          </section>

          {/* 02. Medicine details, salts & unused quantity (exact screenshot match!) */}
          <section
            id="step-medicine"
            className="scroll-mt-24 rounded-3xl bg-white border border-[#E2E7EB] p-6 sm:p-7 space-y-5"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#0F1B24]">
              02. Medicine details, salts &amp; unused quantity
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Medicine / brand name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Metformin ER"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Generic name
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={genericName}
                  onChange={(e) => setGenericName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Metformin Hydrochloride"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                Active salts / drug composition
              </label>
              <input
                type="text"
                maxLength={260}
                value={salts}
                onChange={(e) => setSalts(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                placeholder="Auto-filled by OCR (e.g., Amoxicillin 500 mg, Clavulanic Acid 125 mg)"
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Strength *</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={strength}
                  onChange={(e) => setStrength(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] font-mono text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., 500 mg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Dosage form</label>
                <select
                  value={form}
                  onChange={(e) => {
                    const nextForm = e.target.value as DosageForm;
                    setForm(nextForm);
                    if (nextForm === 'Tablets') setUnitLabel('tablets');
                    else if (nextForm === 'Capsules') setUnitLabel('capsules');
                    else if (nextForm === 'Liquid Bottle') setUnitLabel('bottles');
                    else if (nextForm === 'Inhaler') setUnitLabel('inhalers');
                    else if (nextForm === 'Injection Vial') setUnitLabel('vials');
                    else if (nextForm === 'Saline Bag') setUnitLabel('bags');
                    else setUnitLabel('boxes');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {DOSAGE_FORMS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MedicineCategory)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {MEDICINE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Original bulk qty purchased ({unitLabel}) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={1000000}
                  value={quantityPurchased}
                  onChange={(e) => {
                    const val = Math.max(1, Number(e.target.value) || 1);
                    setQuantityPurchased(val);
                    if (quantityAvailable > val) setQuantityAvailable(val);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] font-mono text-sm tabular-nums focus:outline-none focus:border-[#0E5A49]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Unused sealed qty to donate ({unitLabel}) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={safePurchased}
                  value={quantityAvailable}
                  onChange={(e) => setQuantityAvailable(Math.min(safePurchased, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] font-mono text-sm tabular-nums focus:outline-none focus:border-[#0E5A49]"
                />
              </div>
            </div>

            {/* Unused portion slider matching screenshot */}
            <div className="rounded-2xl bg-[#F7F8F9] border border-[#E2E7EB] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-[#52606D]">Unused portion slider</span>
                <span className="font-semibold text-[#0E5A49] font-mono tabular-nums">
                  {donatedPercent}% donated ({safeAvailable} of {safePurchased})
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={safePurchased}
                value={safeAvailable}
                onChange={(e) => setQuantityAvailable(Number(e.target.value))}
                className="w-full accent-[#0E5A49] cursor-pointer"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Original illness / purchase context
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={originalIllness}
                  onChange={(e) => setOriginalIllness(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Regimen change / clinic surplus"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">
                  Unit label
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="tablets, capsules, bottles..."
                />
              </div>
            </div>
          </section>

          {/* 03. Pickup Info Card */}
          <section
            id="step-pickup"
            className="scroll-mt-24 rounded-3xl bg-white border border-[#E2E7EB] p-6 sm:p-7 space-y-5"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#0F1B24]">
              03. Storage, city &amp; physical pickup info
            </h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Storage condition *</label>
                <select
                  value={storage}
                  onChange={(e) => setStorage(e.target.value as StorageCondition)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {STORAGE_CONDITIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Pickup city *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="e.g., Austin, TX"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Pickup window *</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={pickupWindow}
                  onChange={(e) => setPickupWindow(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-[#0F1B24]">
                    Pickup location address
                  </label>
                  <span className="font-mono text-[11px] text-[#6B7785] tabular-nums">
                    {pickupAddress.length}/200
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={pickupAddress}
                  onChange={(e) => setPickupAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                  placeholder="Enter full pickup address, building/gate, hospital ambulance bay, or pharmacy hub counter..."
                />
                <p className="text-[11px] text-[#6B7785] mt-1">
                  Shown so hospitals, ambulances, couriers, and authorized volunteers can locate the sealed lot for free pickup.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1B24] mb-1">
                Allowed physical pickup, ambulance &amp; courier handoff methods
              </label>
              <p className="text-[11px] text-[#52606D] mb-2">
                Select how hospitals, ambulances, couriers, or pharmacy hubs can collect this sealed lot for free dispensing.
              </p>
              <div className="flex flex-wrap gap-2">
                {HANDOFF_METHODS.map((method) => {
                  const selected = handoffOptions.includes(method);
                  const displayLabel =
                    method === 'Hospital Pickup'
                      ? 'Hospital / Ambulance Pickup'
                      : method === 'Donor Drop-off'
                      ? 'Courier / Donor Drop-off'
                      : 'Community Pharmacy Hub';
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => toggleHandoff(method)}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#0E5A49] bg-[#0E5A49] text-white'
                          : 'border-[#D4DCE2] bg-white text-[#52606D] hover:border-[#0E5A49]'
                      }`}
                    >
                      {displayLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 pt-3 border-t border-[#F0F3F5]">
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Public donor name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Donor type</label>
                <select
                  value={donorType}
                  onChange={(e) => setDonorType(e.target.value as DonorType)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {DONOR_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Preferred recipient</label>
                <select
                  value={preferredRecipient}
                  onChange={(e) => setPreferredRecipient(e.target.value as PreferredRecipient)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm bg-white focus:outline-none focus:border-[#0E5A49]"
                >
                  {PREFERRED_RECIPIENTS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1B24] mb-1.5">Additional notes</label>
              <textarea
                maxLength={1000}
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4DCE2] text-sm focus:outline-none focus:border-[#0E5A49]"
                placeholder="Packaging condition, blister count, or cold-chain notes..."
              />
            </div>
          </section>

          {/* 04. Safety Checks Card */}
          <section
            id="step-safety"
            className="scroll-mt-24 rounded-3xl bg-white border border-[#E2E7EB] p-6 sm:p-7 space-y-5"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#0F1B24]">
              04. Safety checks &amp; publish
            </h2>

            <label className="flex items-center gap-2.5 text-sm text-[#0F1B24] cursor-pointer">
              <input
                type="checkbox"
                checked={prescriptionRequired}
                onChange={(e) => setPrescriptionRequired(e.target.checked)}
                className="w-4 h-4 accent-[#0E5A49]"
              />
              Require prescription verification when recipients request this lot
            </label>

            {/* Rule-Based & Contextual Anomaly Audit */}
            <div
              className={`rounded-2xl p-4 text-xs space-y-2 ${
                (auditResult?.level || anomaly.level) === 'flagged'
                  ? 'bg-red-50 text-red-900 border border-red-200'
                  : (auditResult?.level || anomaly.level) === 'watch'
                  ? 'bg-amber-50 text-amber-900 border border-amber-200'
                  : 'bg-[#F7F8F9] text-[#0F1B24] border border-[#E2E7EB]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold flex items-center gap-1.5">
                  {(auditResult?.level || anomaly.level) === 'clean' ? (
                    <ShieldCheck className="w-4 h-4 text-[#0E5A49]" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  Automated Safety Check (
                  {(auditResult?.level || anomaly.level) === 'flagged'
                    ? 'Flagged for Review'
                    : (auditResult?.level || anomaly.level) === 'watch'
                    ? 'Dispensing Notice'
                    : 'No Rule Issues'}
                  )
                </p>
                <button
                  type="button"
                  disabled={auditing || (!name.trim() && !genericName.trim())}
                  onClick={() => {
                    void runSafetyAudit();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D4DCE2] bg-white text-xs font-semibold text-[#0F1B24] hover:border-[#0E5A49] hover:text-[#0E5A49] disabled:opacity-50 cursor-pointer"
                >
                  {auditing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Run Safety Audit
                </button>
              </div>
              {anomaly.flags.length > 0 && (
                <ul className="list-disc list-inside space-y-0.5">
                  {anomaly.flags.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
              {auditResult && (
                <div className="pt-2 border-t border-black/10 space-y-1">
                  <p className="font-medium">{auditResult.summary}</p>
                  {auditResult.flags.length > 0 && (
                    <ul className="list-disc list-inside space-y-0.5">
                      {auditResult.flags.map((f, i) => (
                        <li key={`ai-${i}`}>{f}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {auditError && <p className="text-red-700 font-medium">{auditError}</p>}
            </div>

            {/* Mandatory Safety Attestations */}
            <div className="rounded-2xl bg-[#EEF8F4] border border-[#CBE5DA] p-5 space-y-3">
              <p className="text-xs font-semibold text-[#0E5A49] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Mandatory Donor Safety Attestations
              </p>
              <label className="flex items-start gap-2.5 text-xs text-[#0F1B24] cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={sealedConfirmed}
                  onChange={(e) => setSealedConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0E5A49]"
                />
                All packs/blisters/bottles are factory-sealed and completely unopened.
              </label>
              <label className="flex items-start gap-2.5 text-xs text-[#0F1B24] cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={storageConfirmed}
                  onChange={(e) => setStorageConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0E5A49]"
                />
                Stored according to label temperature and humidity requirements since purchase.
              </label>
              <label className="flex items-start gap-2.5 text-xs text-[#0F1B24] cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={labelLegibleConfirmed}
                  onChange={(e) => setLabelLegibleConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0E5A49]"
                />
                Original drug name, strength, lot number, and expiry date are clearly legible.
              </label>
            </div>

            {eligibilityVerdict.status === 'rejected' && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Publishing disabled: {eligibilityVerdict.reasons[0]}
              </div>
            )}

            {submitError && <p className="text-xs text-red-700 font-medium">{submitError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || eligibilityVerdict.status === 'rejected'}
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-[#0E5A49] text-white text-sm font-semibold hover:bg-[#0B4639] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-xs cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Publish Free Donation Lot
              </button>
            </div>
          </section>
        </form>
      </div>
    </div>
  );
};
