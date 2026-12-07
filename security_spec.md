# StayEase Firestore Security Specification

## 1. Data Invariants
1. **Identity & Privilege Separation**: Users signing in with Google can only create their own `users/{uid}` profile with `role == 'guest'`, `isActive == true`, and `hotelId == ''`. Only the verified Admin (`manojprasadmurukutla@gmail.com` with `email_verified == true` or an Admin record) can assign `manager`, `housekeeping`, or `admin` roles.
2. **PII Isolation**: User email and phone reside in `users/{uid}/private/info`, readable strictly by `request.auth.uid == uid` or verified Admin. Public hotel search uses zero-PII `roomBlocks/{bookingId}` instead of exposing `bookings`.
3. **Referential & Atomicity Integrity**: Creating a `bookings/{bookingId}` document requires existing `hotels/{hotelId}` and `rooms/{roomId}` documents and an atomic write to `roomBlocks/{bookingId}` via `existsAfter`.
4. **Immutable Ownership & Timestamps**: `guestUid`, `hotelId`, and `createdAt` cannot change after booking creation; server timestamps (`request.time`) are enforced on all `createdAt` and `updatedAt` mutations.
5. **Terminal State Locking**: Once a booking reaches `checked_out` or `cancelled`, or a housekeeping task reaches `completed`, non-admin clients cannot mutate it further.
6. **Zero-`get()` List Queries**: Every `allow list` rule evaluates `resource.data` or `request.auth.token` directly without `get()` or `exists()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation**: Guest attempts `POST /users/{uid}` with `{ role: 'admin', isActive: true }` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: Token with `email: 'manojprasadmurukutla@gmail.com'` and `email_verified: false` attempts admin write -> `PERMISSION_DENIED`.
3. **PII Cross-Read**: Guest A requests `GET /users/{guestB}/private/info` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field on Booking**: Guest creates booking with extra key `isComp: true` -> `PERMISSION_DENIED` (`hasOnly` check).
5. **Orphaned Booking Without RoomBlock**: Guest creates `bookings/{id}` without atomic `roomBlocks/{id}` -> `PERMISSION_DENIED` (`existsAfter` check).
6. **Impersonated Guest UID**: Guest A creates booking with `guestUid: guestB` -> `PERMISSION_DENIED`.
7. **Post-Checkout Booking Tamper**: Guest updates `checked_out` booking back to `pending` -> `PERMISSION_DENIED` (terminal state lock).
8. **Pending Hotel Scraping**: Unauthenticated or guest client runs `LIST /hotels` without `status == 'active'` filter -> `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: Client targets `GET /hotels/a..1500chars` -> `PERMISSION_DENIED` (`isValidId` regex + size <= 128).
10. **Fake Server Timestamp**: Guest creates booking with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
11. **Manager Cross-Hotel Tampering**: Manager of Hotel 1 updates room status in Hotel 2 -> `PERMISSION_DENIED`.
12. **Housekeeping Status Skip**: Staff jumps `pending` task straight to `completed` or modifies `hotelId` -> `PERMISSION_DENIED`.
