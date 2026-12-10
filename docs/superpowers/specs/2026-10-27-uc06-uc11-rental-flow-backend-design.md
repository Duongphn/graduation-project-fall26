# UC06–UC11 Rental Flow Backend Design

## Goal

Implement the backend for the full rental flow (BF-02): create a rental request, Owner review, wallet payment into escrow, handover with photos, return with late fees, and settlement into `COMPLETED` or `DISPUTING`. This spec also settles the rental status-transition matrix and timer rules that `backend-architecture.md` and `rental-order-status.ts` mark `[NEEDS CONFIRMATION]`.

## Current repository context

- `RentalOrder` exists with period, `rentalFee`, `depositAmount`, a lowercase `status` default and `timer.dueAt` (index `timer_due`). No service writes it yet.
- `rental-order-status.ts` lists the eleven statuses in uppercase.
- `GET /toys/:toyId/availability` returns occupied periods of non-terminal rental orders. Terminal statuses are matched by `/^(completed|rejected|cancell?ed|expired)$/i` in both toy repositories, so either case works.
- `Wallet` (user and one `platform` wallet) and `WalletTransaction` (`entryKey` unique, `postingKey`, `reference`) exist as scaffolds. There is no top-up flow.
- `OrderStatusHistory`, `Dispute`, `Notification` and `SystemSetting` exist as scaffolds.
- No MongoDB transactions and no scheduler exist. Tests use fakes through `createApp(overrides)`; none use a real database.
- The frontend `RentalBookingCard` already picks inclusive date ranges and computes `days × priceOrRate`; its submit is disabled waiting for this API.

## Scope

### Included

- UC06 quote and create rental request; UC07 accept/reject; UC08 pay by wallet; UC09 ship/receive; UC10 request return with late fee; UC11 settle GOOD or DAMAGED.
- Rental order list, detail and status history for the Renter and Owner.
- A double-entry wallet ledger with user, `escrow`, `platform` and `external` wallets.
- `GET /wallets/me` and an Admin manual credit endpoint so balances exist without UC20.
- An in-process scheduler for all rental timers.
- Configurable business values through `SystemSetting`.

### Excluded

- Frontend work.
- VNPay top-up (UC20), withdrawals (UC21, UC23).
- User-initiated cancellation (UC15). `CANCELLED` stays in the catalog but nothing produces it yet. Owners who never ship are handled there.
- Dispute handling after creation: responses and Admin ruling (UC17–UC19). This spec only opens the `Dispute` and keeps escrow untouched.
- Ratings (UC24), realtime socket notifications, email notifications.
- A late return that overlaps the next booking of the same toy.
- Vouchers (E04).

## Business settings

`services/system-setting.service.ts` reads these keys from `SystemSetting` and falls back to the defaults below when a key is missing or unparsable.

| Key | Default | Used by |
|---|---|---|
| `rental.ownerResponseHours` | 24 | PENDING timer |
| `rental.paymentHours` | 12 | ACCEPTED timer |
| `rental.receiptAutoConfirmHours` | 48 | SHIPPING timer |
| `rental.settlementHours` | 72 | RETURNING timer |
| `rental.returnReminderHours` | 24 | Reminder before the rental ends |
| `rental.platformFeeRate` | 0.10 | Fee taken from the Owner's rental fee |
| `rental.lateFeeMultiplier` | 1.0 | Late fee per day = daily rate × multiplier |
| `rental.minTrustScore` | 30 | Renter restriction (users without a score pass) |
| `rental.maxDays` | 30 | Longest rental |
| `rental.bookingWindowDays` | 180 | Matches the availability window |

## Dates and time zone

- The business time zone is `Asia/Ho_Chi_Minh` (fixed UTC+7).
- `period.startDate` and `period.endDate` are calendar dates stored as UTC midnight, as the availability endpoint already returns them. Both ends are inclusive: `days = endDate − startDate + 1`.
- `startDate` must be today or later (VN date). `endDate` must not be before `startDate`, `days ≤ maxDays`, and `endDate` must fall inside the booking window.
- "Start of rental" is 00:00 VN time on `startDate`. "Rental end" is 00:00 VN time on the day after `endDate`.
- "End of start day" is 00:00 VN time on the day after `startDate`. Response and payment deadlines are capped there, so a same-day booking still has until the end of that day.

## Status transitions

Every transition writes one `OrderStatusHistory` row (`orderType: 'RENTAL'`, old status, new status, `changedBy`, notes) and a `Notification` for the other party. System transitions store a fixed system actor id (defined in `constants/`) as `changedBy` and the note `system:<timer kind>`.

| From | To | Actor | Conditions and effects | New timer |
|---|---|---|---|---|
| — | `PENDING` | Renter | See UC06 checks | `OWNER_RESPONSE` |
| `PENDING` | `ACCEPTED` | Owner | Before the `OWNER_RESPONSE` deadline, even if the scheduler has not run yet | `PAYMENT` |
| `PENDING` | `REJECTED` | Owner | Reason 5–500 chars; releases the calendar | none |
| `PENDING` | `EXPIRED` | System | `OWNER_RESPONSE` due; releases the calendar | none |
| `ACCEPTED` | `PAID` | Renter | `timer.dueAt > now`; balance ≥ total; pay posting | none |
| `ACCEPTED` | `EXPIRED` | System | `PAYMENT` due; releases the calendar | none |
| `PAID` | `SHIPPING` | Owner | 1–10 handover photos | `RECEIPT_CONFIRM` |
| `SHIPPING` | `IN_USE` | Renter | 1–10 receipt photos; sets `rentalStartedAt` | `RETURN_REMINDER` |
| `SHIPPING` | `IN_USE` | System | `RECEIPT_CONFIRM` due; `autoConfirmed: true`; sets `rentalStartedAt` | `RETURN_REMINDER` |
| `IN_USE` | `RETURNING` | Renter | 1–10 photos, note ≤ 500 chars; fixes `lateDays` and `lateFee` | `SETTLEMENT` |
| `RETURNING` | `COMPLETED` | Owner (`GOOD`) | Settle posting | none |
| `RETURNING` | `COMPLETED` | System | `SETTLEMENT` due; `autoSettled: true`; settle posting | none |
| `RETURNING` | `DISPUTING` | Owner (`DAMAGED`) | Before the `SETTLEMENT` deadline; 1–10 evidence photos, description 10–1000 chars; creates `Dispute`; no money moves | none |

Terminal statuses: `COMPLETED`, `REJECTED`, `EXPIRED`, `CANCELLED`. Every other status holds the calendar. `DISPUTING` is not terminal and keeps blocking listing edits, as today.

Any other transition returns `409 INVALID_RENTAL_TRANSITION`.

## Data model

### `RentalOrder` changes

```text
code              string, unique, "RO" + yyMMdd + 6 random base32 chars
renterId, ownerId, toyId
period            { startDate, endDate }
pricing           { days, dailyRate, rentalFee, depositAmount,
                    platformFeeRate, platformFee, totalPayable }
status            uppercase RentalOrderStatus, default 'PENDING'
timer             { kind, dueAt }            // unset in terminal states and in PAID/DISPUTING
rejectionReason
handover          { ownerPhotos[], shippedAt, renterPhotos[], receivedAt, autoConfirmed }
rentalStartedAt
returnInfo        { photos[], note, requestedAt, lateDays, lateFee }
settlement        { result: 'GOOD' | 'DAMAGED', evidencePhotos[], description,
                    settledAt, autoSettled, disputeId }
lastReminderAt
```

- Photos use the existing `{ url, publicId }` shape.
- `pricing` is a snapshot taken at creation. Later listing price changes do not affect the order.
- The top-level `rentalFee` and `depositAmount` move into `pricing`. Existing indexes stay.
- `timer.kind` is one of `OWNER_RESPONSE`, `PAYMENT`, `RECEIPT_CONFIRM`, `RETURN_REMINDER`, `OVERDUE`, `SETTLEMENT`.

### `Toy` change

Add `bookingVersion: number` (default 0). It exists only to serialize concurrent bookings of one toy (see Concurrency).

### Wallets

- Add typed interfaces to `Wallet` and `WalletTransaction`.
- `ownerType` is one of `user`, `platform`, `escrow`, `external`. Add a partial unique index on `ownerType` for each system type, matching the existing `one_platform_wallet` index.
- System wallets are created on first use.
- `WalletTransaction.type` is `credit` or `debit`; `amount` is a positive integer; `reference` is `{ kind: 'rental_order' | 'admin_credit', id }`.
- `entryKey = postingKey + ':' + walletId`.

### `Dispute`

Created with `orderType: 'rental_order'`, `claimantId: ownerId`, `respondentId: renterId`, `reason: 'DAMAGED_ON_RETURN'`, the Owner's description, and status `open`. Its response timer belongs to UC17 and is not set here.

## Pricing

All amounts are integer VND.

- `rentalFee = days × dailyRate` (`dailyRate` is `toy.priceOrRate`).
- `depositAmount = toy.depositPrice ?? 0`.
- `platformFee = round(rentalFee × platformFeeRate)`, paid by the Owner.
- `totalPayable = rentalFee + depositAmount`. The Renter never pays the platform fee; the quote still shows it.
- `lateDays = ceil((returnInfo.requestedAt − rentalEnd) / 24h)` when positive, else 0.
- `lateFee = min(lateDays × dailyRate × lateFeeMultiplier, depositAmount)`, rounded. It goes to the Owner; the platform takes no share.

`services/rental-pricing.ts` holds these as pure functions: `quote(toy, period, settings)` and `lateFee(order, requestedAt, settings)`.

## Money flows

Each posting runs inside the caller's transaction. `repositories/wallet-ledger.repository.ts` exposes `post(postingKey, reference, entries, session)`, where an entry is `{ walletId, amount }` with a signed amount.

- Entries must sum to 0, otherwise it throws before writing.
- A debit uses `updateOne({ _id, balance: { $gte: amount } }, { $inc: { balance: -amount } })`. No match aborts the transaction with `409 INSUFFICIENT_BALANCE`. The `external` wallet skips the balance condition.
- One `WalletTransaction` per entry. The unique `entryKey` makes a replayed posting fail instead of double-writing.

Invariant: the sum of all wallet balances is always 0. `external` is the only wallet that goes negative, by exactly the total amount credited by Admins.

R = rental fee, D = deposit, F = platform fee, L = late fee.

| Event | `postingKey` | Entries |
|---|---|---|
| Admin credit | `credit:<uuid>` | external −X, user +X |
| UC08 pay | `rental:<orderId>:pay` | renter −(R+D), escrow +(R+D) |
| UC11 GOOD or auto | `rental:<orderId>:settle` | escrow −(R+D), owner +(R−F+L), platform +F, renter +(D−L) |
| UC11 DAMAGED | — | none; escrow keeps R+D for UC19 |

Zero-amount entries are omitted, for example the renter refund when D = L.

## Concurrency

- **Create:** in one transaction, `$inc` the toy's `bookingVersion`, then check for overlapping non-terminal orders, then insert. Two concurrent bookings of the same toy write-conflict on the toy document; the driver retries the loser, which then sees the winner's order and returns 409.
- **Transitions:** a shared helper `transition(orderId, from, to, actor, mutate)` opens a transaction and updates with the filter `{ _id, status: from }`. Zero matches returns `409 INVALID_RENTAL_TRANSITION`. User actions and timers racing on the same order therefore have exactly one winner.
- Transactions use `session.withTransaction()`, which retries transient errors.

## Timers and scheduler

| Status | `timer.kind` | `dueAt` | On due |
|---|---|---|---|
| `PENDING` | `OWNER_RESPONSE` | min(createdAt + ownerResponseHours, end of start day) | → `EXPIRED` |
| `ACCEPTED` | `PAYMENT` | min(acceptedAt + paymentHours, end of start day) | → `EXPIRED` |
| `SHIPPING` | `RECEIPT_CONFIRM` | shippedAt + receiptAutoConfirmHours | → `IN_USE` |
| `IN_USE` | `RETURN_REMINDER` | rental end − returnReminderHours, or now if already past | notify Renter; set `OVERDUE` at rental end. If rental end has already passed, skip this reminder and send the first overdue reminder instead |
| `IN_USE` | `OVERDUE` | rental end, then the next 24h step after now | notify Renter and Owner; set `lastReminderAt`; reschedule to the first 24h step after now, so missed steps are never sent as a backlog |
| `RETURNING` | `SETTLEMENT` | requestedAt + settlementHours | → `COMPLETED` (GOOD, auto) |

`services/rental-timer.service.ts` exposes `runDue(now)`. It loads up to 100 orders with `timer.dueAt <= now`, oldest first, and handles each in its own transaction through the same service methods with the system actor. A failure is logged and retried on the next tick. Status-conditional updates make reprocessing safe.

`server.ts` starts `setInterval(runDue, 60_000)` when `RENTAL_SCHEDULER_ENABLED=true`. It is off in tests.

## API

All routes are under `/api/v1`, require the bearer token, and use the existing `AppError` response shape.

| Method and path | UC | Actor | Body / query | Success |
|---|---|---|---|---|
| `POST /rentals/quote` | 06 | Renter | `{ toyId, startDate, endDate }` | 200 `{ available, pricing, conflicts }` |
| `POST /rentals` | 06 | Renter | `{ toyId, startDate, endDate }` | 201 order |
| `GET /rentals` | — | Renter / Owner | `role=renter\|owner`, `status`, `page`, `limit` | 200 paginated orders |
| `GET /rentals/:id` | 07 | Party | — | 200 order; Owner also gets `renter: { fullName, avatar, trustScore, verified }` |
| `GET /rentals/:id/history` | — | Party | — | 200 timeline |
| `POST /rentals/:id/accept` | 07 | Owner | — | 200 order |
| `POST /rentals/:id/reject` | 07 | Owner | `{ reason }` | 200 order |
| `POST /rentals/:id/pay` | 08 | Renter | — | 200 order |
| `POST /rentals/:id/ship` | 09 | Owner | multipart `photos` | 200 order |
| `POST /rentals/:id/receive` | 09 | Renter | multipart `photos` | 200 order |
| `POST /rentals/:id/return` | 10 | Renter | multipart `photos`, `note` | 200 order |
| `POST /rentals/:id/settle` | 11 | Owner | `result=GOOD`, or `result=DAMAGED` with multipart `photos` and `description` | 200 order |
| `GET /wallets/me` | — | User | `page`, `limit` | 200 `{ balance, currency, transactions }` |
| `POST /admin/wallets/:userId/credit` | — | Admin | `{ amount, note }`, 1 ≤ amount ≤ 100,000,000 | 201 transaction |

### UC06 checks, in order

1. Actor is a verified user, otherwise `403 USER_NOT_VERIFIED`.
2. Toy exists, is `active` and `listingType: 'rent'`, otherwise `404 TOY_NOT_FOUND`.
3. Toy owner is not the actor, otherwise `403 CANNOT_RENT_OWN_LISTING`.
4. Renter `trust.score` is unset or ≥ `minTrustScore`, otherwise `403 RENTER_RESTRICTED`.
5. Dates pass the rules in "Dates and time zone", otherwise `400 VALIDATION_ERROR`.
6. No overlap with a non-terminal order, otherwise `409 RENTAL_DATES_UNAVAILABLE` with `details.conflicts` (occupied periods) and `details.suggestion` (the earliest free range of the same length inside the window, or `null`).

`/rentals/quote` runs checks 1–5 and reports overlap in the body instead of failing.

### Errors

- `404 RENTAL_NOT_FOUND`: the order does not exist or the actor is not its Renter or Owner.
- `403 FORBIDDEN_RENTAL_ACTION`: the actor is a party but the wrong role for the action.
- `409 INVALID_RENTAL_TRANSITION`: wrong current status, or the payment deadline has passed.
- `409 INSUFFICIENT_BALANCE`: `details: { required, balance, shortfall }`.
- Photo rules reuse `validateToyImage`: JPEG/PNG/WebP, 5 MB, signature checked.

## Modules

Following the "Adding a module" steps in `backend-architecture.md`:

- `models/`: updated `rental-order.model.ts`, `toy.model.ts`, typed `wallet.model.ts` and `wallet-transaction.model.ts`.
- `constants/rental-order-status.ts`: add terminal and calendar-holding status sets, timer kinds, and the system actor id; remove the `[NEEDS CONFIRMATION]` comment.
- `interfaces/rental-order.ports.ts`: `RentalPhotoStorage`, `RentalNotifier`, `Clock`.
- `interfaces/wallet.ports.ts`: the ledger port used by services.
- `integrations/cloudinary/`: rental photo storage in folder `rentals/`. `integrations/events/`: notifier writing `Notification`.
- `repositories/wallet-ledger.repository.ts`, `repositories/rental-order.repository.ts` (overlap query, list queries, due-timer query).
- `services/rental-pricing.ts`, `services/system-setting.service.ts`, `services/wallet.service.ts`, `services/rental-order.service.ts`, `services/rental-timer.service.ts`.
- `validations/rental-order.validation.ts`, `validations/wallet.validation.ts`.
- `controllers/rental-order.controller.ts`, `controllers/wallet.controller.ts`.
- `routes/rental-order.routes.ts` (`createRentalOrderRouter`), `routes/wallet.routes.ts` (`createWalletRouter`, including the admin route behind `require-admin`).
- `container.ts` wiring with overrides; `routes/index.ts` mounting.

Photos upload before the transaction opens. If the transaction fails, the uploaded assets are deleted, as `ToyListingService` already does.

## Environment

Transactions need a replica set. Atlas already is one. For local development, run `mongod --replSet rs0` and `rs.initiate()` once, and use a URI with `?replicaSet=rs0`. `server/README.md` and `.env.example` document this and add `RENTAL_SCHEDULER_ENABLED`.

## Testing

- **Unit:** `rental-pricing` (inclusive days, fee rounding, late fee cap, VN midnight boundaries) and `dueAt` calculation.
- **Integration:** add devDependency `mongodb-memory-server` and run `MongoMemoryReplSet`.
  - Ledger: balances always sum to 0; unbalanced postings rejected; insufficient balance rolls back every write; replayed `postingKey` does not double-write.
  - Concurrency: two parallel overlapping creates give one order and one 409; pay racing the payment timer gives one winner.
  - Full flow UC06 → UC11 on the GOOD path and the DAMAGED path, checking every wallet balance and history row.
  - Timers: a fake `Clock` drives `runDue` through expiry, auto-confirm, reminder, overdue and auto-settle.
- **API:** `createApp(overrides)` with fake photo storage and notifier. Validation, 403 versus 404 rules, and error `details` shapes.
- `npm run typecheck`, `npm run lint` and `npm test` pass.

## Implementation phases

Each phase is mergeable and leaves the suite green.

1. **Foundation:** model changes, settings service, wallet ledger with system wallets, `GET /wallets/me`, Admin credit, replica-set test setup.
2. **UC06–UC07:** pricing, quote, create with toy lock, list/detail/history, accept, reject, notifications.
3. **UC08:** pay into escrow.
4. **UC09–UC10:** ship, receive, return with late fee.
5. **UC11:** settle GOOD and DAMAGED, dispute creation.
6. **Scheduler:** `rental-timer.service` and the `server.ts` interval for all six timer kinds.
7. **Docs:** `server/docs/api/rentals.md`, `server/docs/api/wallets.md`, `models.md`, and removing the rental `[NEEDS CONFIRMATION]` note from `backend-architecture.md`.
