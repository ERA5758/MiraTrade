# Firestore Security Specification (Payload-First TDD)

## 1. Data Invariants
1. A user document `/users/{userId}` can only be read, created, or updated by the verified authenticated user matching `userId`.
2. Every subcollection document (`botConfigs`, `backtestRuns`, `riskLogs`, `brokerProfiles`, `activeBots`, `openPositions`, `tradeHistory`) MUST have `ownerId == request.auth.uid`, a verified parent user document `/users/{userId}`, and valid alphanumeric/underscore/hyphen document IDs (`<= 128` chars).
3. All `createdAt` and `updatedAt` timestamps MUST equal `request.time` (server timestamps). `createdAt` and `ownerId` are immutable on update.
4. No shadow/extra fields are permitted (`hasOnly`), and every string/numeric field is strictly bounded.
5. `backtestRuns`, `riskLogs`, `openPositions`, and `tradeHistory` are immutable audit/ledger records (create + read + delete by owner only; no arbitrary updates).
6. Optional `dailyTargetEnabled` (boolean), `dailyTargetUnit` (`"USD"` or `"PCT"`), `dailyTargetUsd` (1 to 10,000,000), and `dailyTargetPct` (0.1 to 1000) in `botConfigs` and `activeBots` are strictly typed and bounded.
7. Subscription invoices in `/users/{userId}/subscriptions/{invoiceId}` require `https://` `checkoutUrl`, valid `planId`/`billingCycle`/`amountIdr`, immutable `transactionId`/`externalId`/`createdAt`, terminal locking once `status == "PAID"`, and no client deletions.
8. User profile `firstLiveConnectedAtMs` tracks the timestamp of the user's first Live (`REAL`) broker connection (non-negative integer) and becomes immutable once recorded so plan validity cannot be arbitrarily reset.
9. Exness referral verification requests in `/referralVerifications/{userId}` can only be created/resubmitted by the verified owner in `PENDING_ADMIN` state with unverified flags (`partnershipMatched: false`, `ftdVerified: false`, `verifiedBalanceUsd: 0`). Only the verified admin (`de.madjor.ryo@gmail.com` with `email_verified == true`) can list all requests or approve/reject (`status` in `APPROVED`, `REJECTED`).

## 2. Adversarial "Dirty Dozen" Payloads Blocked
1. Unauthenticated read/write to `/users/{userId}` -> `PERMISSION_DENIED`.
2. Reading or listing another user's `/users/{otherUid}/botConfigs` -> `PERMISSION_DENIED`.
3. Creating `botConfigs` with `ownerId` spoofed to another UID -> `PERMISSION_DENIED`.
4. Creating `botConfigs` with a shadow field `isAdmin: true` or `unlimitedAccess: true` -> `PERMISSION_DENIED`.
5. Creating `botConfigs` with `gridLevels: 999` or negative `baseVolumeLot: -5` -> `PERMISSION_DENIED`.
6. Updating `botConfigs` to mutate `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
7. Creating `botConfigs` with client-forged timestamp `createdAt` != `request.time` -> `PERMISSION_DENIED`.
8. Injecting a 2KB junk string into `symbol` or `configId` -> `PERMISSION_DENIED`.
9. Writing `users/{userId}` with unverified email (`email_verified == false`) -> `PERMISSION_DENIED`.
10. Creating `brokerProfiles` with invalid `accountType` (e.g. `"ADMIN"`) -> `PERMISSION_DENIED`.
11. Mutating an immutable `backtestRuns` score (`netProfit`) via update -> `PERMISSION_DENIED`.
12. Accessing an undeclared path `/adminSecrets/keys` -> `PERMISSION_DENIED`.
13. Non-admin creating or updating `/referralVerifications/{userId}` with `status: "APPROVED"` -> `PERMISSION_DENIED`.
14. Spoofed admin email with `email_verified == false` attempting to list or approve `/referralVerifications` -> `PERMISSION_DENIED`.

