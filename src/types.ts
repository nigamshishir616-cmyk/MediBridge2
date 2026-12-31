export type DosageForm =
  | 'Tablets'
  | 'Capsules'
  | 'Liquid Bottle'
  | 'Inhaler'
  | 'Injection Vial'
  | 'Saline Bag'
  | 'Test Strips Box';

export type MedicineCategory =
  | 'Antibiotics'
  | 'Chronic Care'
  | 'Pain & Fever'
  | 'Respiratory'
  | 'Diabetes'
  | 'IV & Hydration'
  | 'Vitamins & Recovery';

export type StorageCondition =
  | 'Room Temperature (15–25°C)'
  | 'Cool & Dry (<25°C)'
  | 'Refrigerated (2–8°C)';

export type DonorType =
  | 'Individual'
  | 'Family Household'
  | 'Community Clinic'
  | 'Pharmacy Surplus';

export type PreferredRecipient =
  | 'Anyone in Need'
  | 'Hospitals & Clinics Only'
  | 'NGOs & Relief Programs';

export type HandoffMethod =
  | 'Hospital Pickup'
  | 'Donor Drop-off'
  | 'Community Pharmacy Hub';

export type ListingStatus = 'Available' | 'Paused' | 'Fully Allocated';

export type RecipientType =
  | 'Hospital'
  | 'Community Clinic'
  | 'Health NGO'
  | 'Individual in Need';

export type RequestUrgency = 'Routine' | 'Urgent' | 'Critical';

export type RequestStatus = 'Pending Review' | 'Approved' | 'Handed Off' | 'Declined';

export type AnomalyLevel = 'clean' | 'watch' | 'flagged';

export type RxVerificationStatus =
  | 'Verified'
  | 'Needs Review'
  | 'Flagged'
  | 'Not Required'
  | 'Not Provided';

export interface MedicineListing {
  id: string;
  name: string;
  genericName: string;
  salts?: string;
  strength: string;
  form: DosageForm;
  category: MedicineCategory;
  originalIllness: string;
  quantityPurchased: number;
  quantityAvailable: number;
  unitLabel: string;
  expiryDate: string; // YYYY-MM-DD
  expiryTimestampMs: number;
  lotNumber: string;
  manufacturer: string;
  storage: StorageCondition;
  city: string;
  pickupWindow: string;
  pickupAddress?: string;
  handoffOptions?: HandoffMethod[];
  donorName: string;
  donorType: DonorType;
  donorUid: string;
  preferredRecipient: PreferredRecipient;
  prescriptionRequired: boolean;
  sealedConfirmed: boolean;
  storageConfirmed: boolean;
  labelLegibleConfirmed: boolean;
  notes: string;
  imageUrl?: string;
  ocrScanned?: boolean;
  ocrExtractedExpiry?: string;
  anomalyLevel?: AnomalyLevel;
  anomalyFlags?: string[];
  status: ListingStatus;
  createdAtMs: number;
  updatedAtMs: number;
  isDemo?: boolean;
}

export interface DonationRequest {
  id: string;
  listingId: string;
  donorUid: string;
  requesterUid: string;
  listingName: string;
  listingStrength: string;
  unitLabel: string;
  quantityRequested: number;
  recipientName: string;
  recipientType: RecipientType;
  organizationId: string;
  contactInfo: string;
  urgency: RequestUrgency;
  reason: string;
  handoffMethod?: HandoffMethod;
  preferredPickupDate?: string;
  preferredPickupSlot?: string;
  pickupLocationNote?: string;
  pickupCode?: string;
  rxVerificationStatus?: RxVerificationStatus;
  rxSummary?: string;
  anomalyLevel?: AnomalyLevel;
  anomalyFlags?: string[];
  status: RequestStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export type AppView = 'browse' | 'donate' | 'requests' | 'partners' | 'policy';

export interface PartnerOrg {
  id: string;
  name: string;
  type: 'Hospital' | 'Pharmacy' | 'Medicine Company';
  city: string;
  role: string;
  hours: string;
  contactNote: string;
  specialties: string[];
}

export const DOSAGE_FORMS: DosageForm[] = [
  'Tablets',
  'Capsules',
  'Liquid Bottle',
  'Inhaler',
  'Injection Vial',
  'Saline Bag',
  'Test Strips Box',
];

export const MEDICINE_CATEGORIES: MedicineCategory[] = [
  'Antibiotics',
  'Chronic Care',
  'Pain & Fever',
  'Respiratory',
  'Diabetes',
  'IV & Hydration',
  'Vitamins & Recovery',
];

export const STORAGE_CONDITIONS: StorageCondition[] = [
  'Room Temperature (15–25°C)',
  'Cool & Dry (<25°C)',
  'Refrigerated (2–8°C)',
];

export const DONOR_TYPES: DonorType[] = [
  'Individual',
  'Family Household',
  'Community Clinic',
  'Pharmacy Surplus',
];

export const PREFERRED_RECIPIENTS: PreferredRecipient[] = [
  'Anyone in Need',
  'Hospitals & Clinics Only',
  'NGOs & Relief Programs',
];

export const HANDOFF_METHODS: HandoffMethod[] = [
  'Hospital Pickup',
  'Donor Drop-off',
  'Community Pharmacy Hub',
];

export const RECIPIENT_TYPES: RecipientType[] = [
  'Hospital',
  'Community Clinic',
  'Health NGO',
  'Individual in Need',
];

export const PICKUP_TIME_SLOTS = [
  '09:00 AM – 11:00 AM',
  '11:00 AM – 01:00 PM',
  '02:00 PM – 04:00 PM',
  '04:00 PM – 06:00 PM',
];
