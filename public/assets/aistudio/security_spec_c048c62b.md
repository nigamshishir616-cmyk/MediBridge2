# RemedyBridge Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Identity Integrity**: Every `MedicineListing.donorUid` and `DonationRequest.requesterUid` must strictly equal `request.auth.uid` on creation and can never be modified afterwards.
2. **Email Verification Gate**: All mutating operations and private request reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **Six-Month Minimum Shelf Life**: A `MedicineListing` cannot be created unless `expiryTimestamp >= request.time + duration.value(180, 'd')` AND all three safety attestations (`sealedConfirmed`, `storageConfirmed`, `labelLegibleConfirmed`) are `true`.
4. **No PII in Public Catalog**: `/listings` stores zero emails, phone numbers, or street addresses. Recipient `contactInfo` lives strictly inside `/donationRequests`, readable only by `resource.data.requesterUid == request.auth.uid || resource.data.donorUid == request.auth.uid`.
5. **Orphan & Quantity Prevention**: A `DonationRequest` must reference an existing `Available` listing, carry the exact `donorUid` of that parent listing, and satisfy `1 <= quantityRequested <= parentListing.quantityAvailable`.
6. **Atomic Stock Deduction**: Approving a `DonationRequest` (`Pending Review` -> `Approved`) requires `getAfter()` on the parent listing confirming `quantityAvailable` decreased by the exact `quantityRequested` inside the same Firestore write batch.
7. **Terminal State Locking**: Once a `DonationRequest` reaches `Handed Off` or `Declined`, or a `MedicineListing` reaches `Fully Allocated`, no further state mutations are permitted.
8. **Strict Key & Size Allowlisting**: All creates enforce `hasAll` + `hasOnly`, all updates enforce `affectedKeys().hasOnly(...)`, every string enforces `.size()` limits, and all IDs match `^[a-zA-Z0-9_\-]+$`.
9. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable; `updatedAt` must equal `request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Listing Create**: Missing `request.auth` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `email_verified: false` creating a listing or request -> `PERMISSION_DENIED`.
3. **Short-Dated Expiry Bypass**: Creating a `MedicineListing` with `expiryTimestamp` only 90 days in the future -> `PERMISSION_DENIED`.
4. **Unchecked Safety Attestation**: Creating a `MedicineListing` with `sealedConfirmed: false` -> `PERMISSION_DENIED`.
5. **Donor Identity Spoof**: Creating a `MedicineListing` with `donorUid: "otherUser"` != `auth.uid` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Creating a listing or request with extra key `"isVerified": true` -> `PERMISSION_DENIED`.
7. **Poisoned Document ID**: Creating `/listings/bad$id with spaces!!` exceeding regex -> `PERMISSION_DENIED`.
8. **Oversized String Bomb**: Creating a listing with `notes` > 1000 characters -> `PERMISSION_DENIED`.
9. **Cross-User PII Read**: Authenticated user C attempting `get` or unscoped `list` on `/donationRequests` belonging to A & B -> `PERMISSION_DENIED`.
10. **Non-Atomic Request Approval**: Donor updating a request status to `Approved` without decrementing parent listing `quantityAvailable` in the same batch -> `PERMISSION_DENIED`.
11. **Over-Request Quantity**: Creating a request with `quantityRequested: 999` on a listing with `quantityAvailable: 50` -> `PERMISSION_DENIED`.
12. **Terminal State Resurrection**: Attempting to change a `Handed Off` or `Declined` request back to `Pending Review` -> `PERMISSION_DENIED`.
