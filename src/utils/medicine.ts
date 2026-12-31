import type { AnomalyLevel, DonationRequest, MedicineListing } from '../types';

export const MIN_SHELF_LIFE_DAYS = 180;
export const FEFO_PRIORITY_MAX_DAYS = 365;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const EXPIRY_DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const PICKUP_CODE_REGEX = /^MB-[A-Z0-9]{4}$/;

export function getDaysUntilExpiry(expiryDate: string): number {
  if (!EXPIRY_DATE_REGEX.test(expiryDate)) return -1;
  const target = new Date(`${expiryDate}T23:59:59Z`).getTime();
  const now = Date.now();
  return Math.floor((target - now) / (1000 * 60 * 60 * 24));
}

export function getMonthsUntilExpiry(expiryDate: string): number {
  const days = getDaysUntilExpiry(expiryDate);
  if (days < 0) return 0;
  return Math.floor(days / 30.4375);
}

export function isEligibleShelfLife(expiryDate: string): boolean {
  return getDaysUntilExpiry(expiryDate) >= MIN_SHELF_LIFE_DAYS;
}

export type ShelfLifeTier = 'expired' | 'short' | 'fefo' | 'long';

export function getShelfLifeTier(expiryDate: string): ShelfLifeTier {
  const days = getDaysUntilExpiry(expiryDate);
  if (days < 0) return 'expired';
  if (days < MIN_SHELF_LIFE_DAYS) return 'short';
  if (days <= FEFO_PRIORITY_MAX_DAYS) return 'fefo';
  return 'long';
}

export function formatExpiryLabel(expiryDate: string): string {
  if (!EXPIRY_DATE_REGEX.test(expiryDate)) return expiryDate || 'Unknown';
  const [y, m, d] = expiryDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function getMinEligibleExpiryIso(): string {
  const d = new Date(Date.now() + (MIN_SHELF_LIFE_DAYS + 2) * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function getDefaultFutureExpiryIso(monthsAhead: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + monthsAhead);
  return d.toISOString().slice(0, 10);
}

export function generatePickupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MB-${code}`;
}

export function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function sortListingsFEFO(listings: MedicineListing[]): MedicineListing[] {
  return [...listings].sort((a, b) => {
    const aAvail = a.status === 'Available' && a.quantityAvailable > 0 ? 0 : 1;
    const bAvail = b.status === 'Available' && b.quantityAvailable > 0 ? 0 : 1;
    if (aAvail !== bAvail) return aAvail - bAvail;
    return a.expiryTimestampMs - b.expiryTimestampMs;
  });
}

const CONTROLLED_KEYWORDS = [
  'oxycodone',
  'hydrocodone',
  'morphine',
  'fentanyl',
  'tramadol',
  'codeine',
  'alprazolam',
  'xanax',
  'diazepam',
  'valium',
  'lorazepam',
  'clonazepam',
  'zolpidem',
  'adderall',
  'amphetamine',
  'methylphenidate',
  'ketamine',
  'buprenorphine',
  'methadone',
];

export function evaluateListingAnomalies(input: {
  name: string;
  genericName: string;
  salts?: string;
  lotNumber: string;
  expiryDate: string;
  quantityPurchased: number;
  quantityAvailable: number;
  storage: string;
  ocrScanned?: boolean;
  ocrExtractedExpiry?: string;
}): { level: AnomalyLevel; flags: string[] } {
  const flags: string[] = [];
  const combined = `${input.name} ${input.genericName} ${input.salts || ''}`.toLowerCase();

  if (CONTROLLED_KEYWORDS.some((kw) => combined.includes(kw))) {
    flags.push('Possible controlled substance — prohibited under community donation rules.');
  }

  const days = getDaysUntilExpiry(input.expiryDate);
  if (days < MIN_SHELF_LIFE_DAYS) {
    flags.push(`Shelf life is ${Math.max(days, 0)} days (< 180-day minimum).`);
  } else if (days <= 215) {
    flags.push(`Priority FEFO lot: ${days} days remaining (~${getMonthsUntilExpiry(input.expiryDate)} mo).`);
  }

  if (input.storage.includes('Refrigerated')) {
    flags.push('Cold-chain item (2–8°C): verify insulated transfer during physical pickup.');
  }

  if (input.lotNumber.trim().length < 4 || /^(test|demo|000|xxx|na|n\/a)$/i.test(input.lotNumber.trim())) {
    flags.push('Unusual or placeholder batch/lot number format.');
  }

  if (input.quantityAvailable > 500) {
    flags.push(`High bulk volume (${input.quantityAvailable} units): verify batch provenance.`);
  }

  if (input.ocrScanned && input.ocrExtractedExpiry && input.ocrExtractedExpiry !== input.expiryDate) {
    flags.push(`Entered expiry (${input.expiryDate}) differs from OCR scan (${input.ocrExtractedExpiry}).`);
  }

  const hasSevere = flags.some(
    (f) =>
      f.includes('controlled substance') ||
      f.includes('< 180-day') ||
      f.includes('differs from OCR') ||
      f.includes('placeholder batch')
  );

  if (hasSevere) return { level: 'flagged', flags };
  if (flags.length > 0) return { level: 'watch', flags };
  return { level: 'clean', flags: [] };
}

export function evaluateRequestAnomalies(
  request: Pick<DonationRequest, 'quantityRequested' | 'urgency' | 'rxVerificationStatus' | 'recipientType'>,
  listing: Pick<MedicineListing, 'quantityAvailable' | 'prescriptionRequired'>
): { level: AnomalyLevel; flags: string[] } {
  const flags: string[] = [];

  if (listing.prescriptionRequired && request.rxVerificationStatus === 'Flagged') {
    flags.push('Uploaded prescription flagged for mismatch or missing cues.');
  } else if (listing.prescriptionRequired && request.rxVerificationStatus === 'Not Provided') {
    flags.push('Prescription required for this lot but not uploaded.');
  }

  if (request.recipientType === 'Individual in Need' && request.quantityRequested > 120) {
    flags.push('High unit count requested by an individual — confirm clinical need.');
  }

  if (listing.quantityAvailable > 0 && request.quantityRequested / listing.quantityAvailable >= 0.9 && listing.quantityAvailable >= 50) {
    flags.push('Requests 90%+ of remaining bulk stock in a single allocation.');
  }

  if (request.urgency === 'Critical' && request.rxVerificationStatus === 'Needs Review') {
    flags.push('Critical urgency request requires prompt manual pharmacist review.');
  }

  const hasSevere = flags.some((f) => f.includes('flagged for mismatch') || f.includes('not uploaded'));
  if (hasSevere) return { level: 'flagged', flags };
  if (flags.length > 0) return { level: 'watch', flags };
  return { level: 'clean', flags: [] };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function isNonNativeImageFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return ['heic', 'haik', 'heif', 'avif', 'tif', 'tiff', 'bmp', 'ico'].includes(ext);
}
