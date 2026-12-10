# UC06–UC11 Rental Flow Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the backend for the full rental flow (request → review → wallet payment into escrow → handover → return → settlement), with a double-entry wallet ledger and an in-process timer scheduler.

**Architecture:** New services follow the existing MVC layering (`routes → controllers → services → repositories/models`, ports in `interfaces/`, adapters in `integrations/`, wiring in `container.ts`). Every money movement and status change runs inside one MongoDB transaction; the ledger enforces zero-sum postings; a `setInterval` loop drives timers through the same service methods users call.

**Tech Stack:** Node 20, TypeScript (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), Express 5, Mongoose 8, Vitest 5, Supertest, new devDependency `mongodb-memory-server`.

**Spec:** `docs/superpowers/specs/2026-10-27-uc06-uc11-rental-flow-backend-design.md`. Read it before starting any task; this plan does not repeat its tables.

## Global Constraints

- All paths below are relative to `server/` unless they start with `docs/`.
- Money is integer VND. `platformFee = Math.round(rentalFee × platformFeeRate)`; late fee rounded with `Math.round`.
- Business time zone `Asia/Ho_Chi_Minh`, fixed UTC+7, no DST. Calendar dates are stored as UTC midnight.
- Defaults: ownerResponseHours 24, paymentHours 12, receiptAutoConfirmHours 48, settlementHours 72, returnReminderHours 24, platformFeeRate 0.10, lateFeeMultiplier 1.0, minTrustScore 30, maxDays 30, bookingWindowDays 180.
- Stored rental statuses are uppercase values from `src/constants/rental-order-status.ts`.
- Photos: 1–10 per action, JPEG/PNG/WebP, ≤ 5 MB, checked with `validateToyImage`. Multipart field name `photos`.
- ESLint MVC boundaries in `eslint.config.mjs` must keep passing: services never import `integrations/`; controllers never import `models/`, `repositories/`, `integrations/`.
- Error responses use `AppError(statusCode, code, message, details?)`; codes exactly as in the spec's "Errors" and "UC06 checks" sections.
- Comments in code follow the repo's habit: short, Vietnamese, only where intent is not obvious.
- **Commits:** the user commits personally. Each task's last step is to print the suggested `git add`/`git commit` commands for the user, not to run them. `docs/superpowers/` is gitignored, so docs under it need `git add -f`.
- Every task ends green on `npm run typecheck`, `npm run lint`, `npm test` (run from `server/`).

## Review Focus

1. Renter balance exactly equal to `totalPayable` must pay successfully (`$gte`, not `$gt`). Test added in Task 8.
2. A rent toy with no `depositPrice` (deposit 0): payment, settlement and late fee must work with zero-amount entries omitted, not crash or write 0-amount transactions. Test added in Task 11.
3. Back-to-back bookings: a request starting the day after an existing `endDate` must succeed; one starting on that `endDate` must 409. Test added in Task 6.
4. A failed action after photo upload (wrong status, wrong role) must delete the uploaded photos and leave the order unchanged. Test added in Task 9.
5. Admin credit with a non-existent user, a non-integer or out-of-range amount, or a USER token must return 404 / 400 / 403 and write nothing. Test added in Task 4.

---

## File map

| File | Responsibility | Task |
|---|---|---|
| `src/constants/rental-order-status.ts` | statuses, terminal set, timer kinds, system actor id | 1 |
| `src/types/rental-order.types.ts` | `RentalSettings`, `RentalPricing`, DTOs | 1, 5 |
| `src/services/rental-time.ts` | pure date/deadline helpers, free-range suggestion | 1 |
| `src/services/rental-pricing.ts` | pure quote and late fee | 1 |
| `src/services/system-setting.service.ts` | settings with defaults | 2 |
| `tests/helpers/replset.ts`, `tests/helpers/rental-fixtures.ts` | in-memory replica set, fixtures, fakes | 2, 5 |
| `src/repositories/transaction.ts` | `withTransaction` helper | 3 |
| `src/models/wallet.model.ts`, `wallet-transaction.model.ts` | typed wallet models | 3 |
| `src/interfaces/wallet.ports.ts` | ledger port | 3 |
| `src/repositories/wallet-ledger.repository.ts` | double-entry ledger | 3 |
| `src/services/wallet.service.ts`, `validations/wallet.validation.ts`, `controllers/wallet.controller.ts`, `routes/wallet.routes.ts` | wallet API | 4 |
| `src/models/rental-order.model.ts`, `toy.model.ts` | rental fields, `bookingVersion` | 5 |
| `src/interfaces/rental-order.ports.ts` | photo storage, notifier, clock, settings provider | 5 |
| `src/integrations/cloudinary/default-storages.ts`, `integrations/events/rental-order-notifier.ts` | adapters | 5 |
| `src/repositories/rental-order.repository.ts` | overlap, list, due queries | 5 |
| `src/services/rental-order.service.ts` | all rental actions | 6–11 |
| `src/validations/rental-order.validation.ts`, `controllers/rental-order.controller.ts`, `routes/rental-order.routes.ts` | rental API | 6–11 |
| `src/middlewares/upload.middleware.ts` | `imageArrayUpload(field)` factory | 9 |
| `src/services/rental-timer.service.ts`, `src/server.ts`, `src/app.ts`, `src/config/env.ts` | scheduler | 12 |
| `docs/api/rentals.md`, `docs/api/wallets.md`, `docs/models.md`, `docs/backend-architecture.md`, `README.md`, `.env.example` | docs | 13 |

---

### Task 1: Rental constants, time helpers and pricing (pure)

**Files:**
- Modify: `src/constants/rental-order-status.ts`
- Create: `src/types/rental-order.types.ts`, `src/services/rental-time.ts`, `src/services/rental-pricing.ts`
- Test: `tests/rental-time.test.ts`, `tests/rental-pricing.test.ts`

**Interfaces:**
- Produces (constants):
  - `TERMINAL_RENTAL_STATUSES: readonly RentalOrderStatus[]` = `['COMPLETED','REJECTED','EXPIRED','CANCELLED']`
  - `rentalTimerKinds = ['OWNER_RESPONSE','PAYMENT','RECEIPT_CONFIRM','RETURN_REMINDER','OVERDUE','SETTLEMENT'] as const`, `type RentalTimerKind`
  - `SYSTEM_ACTOR_ID = '000000000000000000000001'`
- Produces (types): `RentalSettings` (the ten keys in Global Constraints, camelCase, numbers), `RentalPeriod { startDate: Date; endDate: Date }`, `RentalPricing { days; dailyRate; rentalFee; depositAmount; platformFeeRate; platformFee; totalPayable }`, `DateRange { startDate: string; endDate: string }` (`YYYY-MM-DD`).
- Produces (`rental-time.ts`):
  - `parseDateOnly(value: unknown): Date | null` — strict `YYYY-MM-DD`, real calendar date, UTC midnight
  - `formatDateOnly(date: Date): string`
  - `vnToday(now: Date): Date` — VN calendar date of `now`, as UTC midnight
  - `startOfRental(startDate: Date): Date` — `startDate − 7h`
  - `rentalEnd(endDate: Date): Date` — `endDate + 24h − 7h`
  - `inclusiveDays(period: RentalPeriod): number`
  - `addHours(date: Date, hours: number): Date`
  - `assertBookablePeriod(period: RentalPeriod, now: Date, settings: RentalSettings): void` — throws `AppError(400,'VALIDATION_ERROR',…)` per spec "Dates and time zone"
  - `suggestFreeRange(occupied: RentalPeriod[], days: number, windowStart: Date, windowEnd: Date): RentalPeriod | null` — earliest start among `windowStart` and each `occupied.endDate + 1 day` (sorted) whose `days`-long range overlaps nothing and ends ≤ `windowEnd`
  - `ownerResponseDue(createdAt, startDate, s)`, `paymentDue(acceptedAt, startDate, s)` → `min(t + hours, startOfRental(startDate))`; `receiptDue(shippedAt, s)`; `returnReminderDue(endDate, now, s)` → `max(rentalEnd − returnReminderHours, now)`; `settlementDue(requestedAt, s)`. All return `Date`.
- Produces (`rental-pricing.ts`):
  - `quotePricing(toy: { priceOrRate: number; depositPrice?: number | undefined }, period: RentalPeriod, settings: RentalSettings): RentalPricing`
  - `computeLateFee(input: { endDate: Date; dailyRate: number; depositAmount: number }, requestedAt: Date, settings: RentalSettings): { lateDays: number; lateFee: number }`
- Produces (`DEFAULT_RENTAL_SETTINGS: RentalSettings`) exported from `src/types/rental-order.types.ts`.

- [ ] **Step 1: Write the failing tests**

`tests/rental-time.test.ts`:
```ts
const d = (s: string) => parseDateOnly(s)!;
it('parses strict dates', () => {
  expect(parseDateOnly('2026-11-05')?.toISOString()).toBe('2026-11-05T00:00:00.000Z');
  expect(parseDateOnly('2026-02-30')).toBeNull();
  expect(parseDateOnly('2026-1-5')).toBeNull();
  expect(parseDateOnly(20261105)).toBeNull();
});
it('uses the VN calendar day', () => {
  expect(formatDateOnly(vnToday(new Date('2026-11-01T16:59:00Z')))).toBe('2026-11-01');
  expect(formatDateOnly(vnToday(new Date('2026-11-01T17:30:00Z')))).toBe('2026-11-02');
});
it('computes rental boundaries', () => {
  expect(startOfRental(d('2026-11-05')).toISOString()).toBe('2026-11-04T17:00:00.000Z');
  expect(rentalEnd(d('2026-11-07')).toISOString()).toBe('2026-11-07T17:00:00.000Z');
  expect(inclusiveDays({ startDate: d('2026-11-05'), endDate: d('2026-11-07') })).toBe(3);
});
it('rejects unbookable periods', () => {
  const now = new Date('2026-11-01T03:00:00Z');
  const s = DEFAULT_RENTAL_SETTINGS;
  expect(() => assertBookablePeriod({ startDate: d('2026-10-31'), endDate: d('2026-11-02') }, now, s)).toThrow(/VALIDATION|past|today/i);
  expect(() => assertBookablePeriod({ startDate: d('2026-11-05'), endDate: d('2026-11-04') }, now, s)).toThrow();
  expect(() => assertBookablePeriod({ startDate: d('2026-11-02'), endDate: d('2026-12-02') }, now, s)).toThrow(); // 31 days
  expect(() => assertBookablePeriod({ startDate: d('2027-04-29'), endDate: d('2027-04-30') }, now, s)).toThrow(); // beyond 180-day window
  expect(() => assertBookablePeriod({ startDate: d('2026-11-01'), endDate: d('2026-11-30') }, now, s)).not.toThrow();
});
it('caps deadlines at the start of rental', () => {
  const s = DEFAULT_RENTAL_SETTINGS;
  expect(ownerResponseDue(new Date('2026-11-01T03:00:00Z'), d('2026-11-05'), s).toISOString()).toBe('2026-11-02T03:00:00.000Z');
  expect(ownerResponseDue(new Date('2026-11-01T03:00:00Z'), d('2026-11-02'), s).toISOString()).toBe('2026-11-01T17:00:00.000Z');
  expect(paymentDue(new Date('2026-11-01T03:00:00Z'), d('2026-11-05'), s).toISOString()).toBe('2026-11-01T15:00:00.000Z');
  expect(returnReminderDue(d('2026-11-07'), new Date('2026-11-01T00:00:00Z'), s).toISOString()).toBe('2026-11-06T17:00:00.000Z');
  const late = new Date('2026-11-07T10:00:00Z');
  expect(returnReminderDue(d('2026-11-07'), late, s)).toEqual(late);
});
it('suggests the earliest free range of the same length', () => {
  const occupied = [{ startDate: d('2026-11-05'), endDate: d('2026-11-07') }];
  expect(suggestFreeRange(occupied, 3, d('2026-11-04'), d('2027-04-29'))).toEqual({ startDate: d('2026-11-08'), endDate: d('2026-11-10') });
  expect(suggestFreeRange(occupied, 1, d('2026-11-04'), d('2027-04-29'))).toEqual({ startDate: d('2026-11-04'), endDate: d('2026-11-04') });
  expect(suggestFreeRange(occupied, 3, d('2026-11-05'), d('2026-11-09'))).toBeNull();
});
```

`tests/rental-pricing.test.ts`:
```ts
const period = { startDate: parseDateOnly('2026-11-05')!, endDate: parseDateOnly('2026-11-07')! };
it('quotes rent, deposit and owner-paid fee', () => {
  expect(quotePricing({ priceOrRate: 50_000, depositPrice: 200_000 }, period, DEFAULT_RENTAL_SETTINGS)).toEqual({
    days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000,
    platformFeeRate: 0.1, platformFee: 15_000, totalPayable: 350_000,
  });
});
it('rounds the fee and defaults deposit to 0', () => {
  const p = quotePricing({ priceOrRate: 33_333 }, { ...period, endDate: period.startDate }, DEFAULT_RENTAL_SETTINGS);
  expect(p.platformFee).toBe(3_333);
  expect(p.depositAmount).toBe(0);
  expect(p.totalPayable).toBe(33_333);
});
it('charges late days rounded up and caps at the deposit', () => {
  const input = { endDate: period.endDate, dailyRate: 50_000, depositAmount: 200_000 };
  const s = DEFAULT_RENTAL_SETTINGS;
  expect(computeLateFee(input, new Date('2026-11-07T16:59:00Z'), s)).toEqual({ lateDays: 0, lateFee: 0 });
  expect(computeLateFee(input, new Date('2026-11-09T03:00:00Z'), s)).toEqual({ lateDays: 2, lateFee: 100_000 });
  expect(computeLateFee(input, new Date('2026-11-12T03:00:00Z'), s)).toEqual({ lateDays: 5, lateFee: 200_000 });
  expect(computeLateFee({ ...input, depositAmount: 0 }, new Date('2026-11-09T03:00:00Z'), s).lateFee).toBe(0);
});
```

- [ ] **Step 2: Run tests, expect FAIL** — `npx vitest run tests/rental-time.test.ts tests/rental-pricing.test.ts` → module not found.
- [ ] **Step 3: Implement the constants, types and the two pure modules** with the signatures above. Remove the `[NEEDS CONFIRMATION]` comment from `rental-order-status.ts`.
- [ ] **Step 4: Run tests, expect PASS**, then `npm run typecheck && npm run lint`.
- [ ] **Step 5: Print commit commands for the user**
```bash
git add server/src/constants/rental-order-status.ts server/src/types/rental-order.types.ts server/src/services/rental-time.ts server/src/services/rental-pricing.ts server/tests/rental-time.test.ts server/tests/rental-pricing.test.ts
git commit -m "feat(server): add rental pricing and date rules"
```

---

### Task 2: Replica-set test harness and system settings

**Files:**
- Modify: `package.json` (devDependency `mongodb-memory-server`), `vitest.config.ts`
- Create: `tests/helpers/replset.ts`, `src/services/system-setting.service.ts`
- Modify: `src/models/system-setting.model.ts` (add `ISystemSetting` and typed `Model`)
- Test: `tests/system-setting.test.ts`

**Interfaces:**
- Produces (`tests/helpers/replset.ts`): `startReplSet(): Promise<void>` (starts `MongoMemoryReplSet` with `{ replSet: { count: 1, storageEngine: 'wiredTiger' } }`, connects mongoose, runs `mongoose.connection.syncIndexes()`), `stopReplSet(): Promise<void>`, `resetDatabase(): Promise<void>` (`deleteMany({})` on every collection, keeps indexes).
- Produces: `class SystemSettingService { constructor(model?: Model<ISystemSetting>); getRentalSettings(): Promise<RentalSettings> }`. Keys are `rental.<camelCaseName>` as in the spec. Values are stored as strings; a value that is not a finite number ≥ 0 falls back to the default.

- [ ] **Step 1: Install** — `npm install -D mongodb-memory-server`. In `vitest.config.ts` set `hookTimeout: 120_000` and `testTimeout: 30_000` (first run downloads the mongod binary).
- [ ] **Step 2: Write the failing test** `tests/system-setting.test.ts` (uses `startReplSet`/`stopReplSet` in `beforeAll`/`afterAll`, `resetDatabase` in `beforeEach`):
```ts
it('returns defaults when nothing is stored', async () => {
  expect(await new SystemSettingService().getRentalSettings()).toEqual(DEFAULT_RENTAL_SETTINGS);
});
it('reads stored overrides and ignores invalid values', async () => {
  await SystemSetting.create([
    { key: 'rental.paymentHours', value: '6' },
    { key: 'rental.platformFeeRate', value: '0.15' },
    { key: 'rental.maxDays', value: 'abc' },
  ]);
  const s = await new SystemSettingService().getRentalSettings();
  expect(s.paymentHours).toBe(6);
  expect(s.platformFeeRate).toBe(0.15);
  expect(s.maxDays).toBe(30);
});
```
- [ ] **Step 3: Run, expect FAIL.**
- [ ] **Step 4: Implement** the helper, the typed model and the service.
- [ ] **Step 5: Run `npm test`, expect PASS** (whole suite, to confirm the existing fake-based tests still pass next to a real DB), then typecheck and lint.
- [ ] **Step 6: Print commit commands for the user** (`feat(server): add system settings and replica-set test harness`).

---

### Task 3: Double-entry wallet ledger

**Files:**
- Modify: `src/models/wallet.model.ts`, `src/models/wallet-transaction.model.ts`, `src/models/index.ts`
- Create: `src/repositories/transaction.ts`, `src/interfaces/wallet.ports.ts`, `src/repositories/wallet-ledger.repository.ts`
- Test: `tests/wallet-ledger.test.ts`

**Interfaces:**
- Models: `IWallet { _id; userId?; ownerType: 'user'|'platform'|'escrow'|'external'; balance; currency; status; createdAt; updatedAt }`, `IWalletTransaction { _id; walletId; entryKey; postingKey; amount; type: 'credit'|'debit'; reference?: { kind: 'rental_order'|'admin_credit'; id }; description?; createdAt }`. Add partial unique indexes `one_escrow_wallet` and `one_external_wallet`, same shape as `one_platform_wallet`.
- `withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T>` — `mongoose.startSession()` + `session.withTransaction`, always `endSession()`; returns `work`'s result.
- `interfaces/wallet.ports.ts`:
  - `type SystemWalletType = 'platform' | 'escrow' | 'external'`
  - `interface WalletRecord { id: string; userId?: string; ownerType: IWallet['ownerType']; balance: number; currency: string }`
  - `interface LedgerEntry { walletId: string; amount: number }` (signed; positive = credit)
  - `interface LedgerReference { kind: 'rental_order' | 'admin_credit'; id: string }`
  - `interface WalletLedgerPort { getOrCreateUserWallet(userId: string, session?: ClientSession): Promise<WalletRecord>; getOrCreateSystemWallet(type: SystemWalletType, session?: ClientSession): Promise<WalletRecord>; post(postingKey: string, reference: LedgerReference, entries: LedgerEntry[], session: ClientSession, description?: string): Promise<void>; listTransactions(walletId: string, page: number, limit: number): Promise<{ items: IWalletTransaction[]; total: number }>; }`
- `class WalletLedgerRepository implements WalletLedgerPort`.
  - `post` throws `Error('UNBALANCED_POSTING')` when entries sum ≠ 0 or any amount is not an integer, before any write.
  - Skips entries with amount 0.
  - On a failed guarded debit, throws `AppError(409,'INSUFFICIENT_BALANCE', …, { required, balance, shortfall })`.
  - `entryKey = \`${postingKey}:${walletId}\``.
  - Get-or-create uses `findOneAndUpdate` with `upsert` and `$setOnInsert`.

- [ ] **Step 1: Write the failing tests** `tests/wallet-ledger.test.ts` (replica set). Helper `sumBalances()` = aggregate of all `Wallet.balance`.
```ts
it('moves money between wallets and keeps the sum at zero', async () => {
  const user = await ledger.getOrCreateUserWallet(userId);
  const external = await ledger.getOrCreateSystemWallet('external');
  await withTransaction((s) => ledger.post('credit:1', ref, [{ walletId: external.id, amount: -500 }, { walletId: user.id, amount: 500 }], s));
  expect((await Wallet.findById(user.id))!.balance).toBe(500);
  expect((await Wallet.findById(external.id))!.balance).toBe(-500);
  expect(await sumBalances()).toBe(0);
  expect(await WalletTransaction.countDocuments({ postingKey: 'credit:1' })).toBe(2);
});
it('rejects unbalanced postings before writing', async () => {
  await expect(withTransaction((s) => ledger.post('bad', ref, [{ walletId: a.id, amount: 10 }], s))).rejects.toThrow('UNBALANCED_POSTING');
  expect(await WalletTransaction.countDocuments()).toBe(0);
});
it('rolls back everything on insufficient balance', async () => {
  // user has 100; tries to move 150 to escrow
  const err = await withTransaction((s) => ledger.post('pay', ref, [{ walletId: user.id, amount: -150 }, { walletId: escrow.id, amount: 150 }], s)).catch((e) => e);
  expect(err).toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_BALANCE', details: { required: 150, balance: 100, shortfall: 50 } });
  expect((await Wallet.findById(escrow.id))!.balance).toBe(0);
  expect(await WalletTransaction.countDocuments({ postingKey: 'pay' })).toBe(0);
});
it('never double-writes a replayed posting key', async () => {
  await withTransaction((s) => ledger.post('k', ref, entries, s));
  await expect(withTransaction((s) => ledger.post('k', ref, entries, s))).rejects.toThrow();
  expect(await sumBalances()).toBe(0);
  expect(await WalletTransaction.countDocuments({ postingKey: 'k' })).toBe(2);
});
it('creates exactly one system wallet per type under concurrency', async () => {
  await Promise.all([ledger.getOrCreateSystemWallet('escrow'), ledger.getOrCreateSystemWallet('escrow')]);
  expect(await Wallet.countDocuments({ ownerType: 'escrow' })).toBe(1);
});
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** models, `withTransaction`, port, repository. Note: concurrent upserts can raise a duplicate-key error (E11000); retry once with a plain `findOne`.
- [ ] **Step 4: Run, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): add double-entry wallet ledger`).

---

### Task 4: Wallet API (`GET /wallets/me`, Admin credit)

**Files:**
- Create: `src/services/wallet.service.ts`, `src/validations/wallet.validation.ts`, `src/controllers/wallet.controller.ts`, `src/routes/wallet.routes.ts`
- Modify: `src/container.ts`, `src/routes/index.ts`
- Test: `tests/wallet-api.test.ts`

**Interfaces:**
- Consumes: `WalletLedgerPort`, `withTransaction` (Task 3).
- Produces:
  - `class WalletService { constructor(ledger: WalletLedgerPort, userModel?: Model<IUser>); getMyWallet(actor: RequestActor, query: { page: number; limit: number }): Promise<WalletSummaryDto>; adminCredit(actor: RequestActor, userId: string, input: { amount: number; note?: string }): Promise<AdminCreditDto> }`
  - `WalletSummaryDto { balance; currency; transactions: { id; amount; type; description?; reference?: { kind; id }; createdAt }[]; total; page; limit }`
  - `AdminCreditDto { postingKey; walletId; amount; balance }`
  - `createWalletRouter(service: WalletService): Router` — `GET /wallets/me` (`authenticate, requireActor`), `POST /admin/wallets/:userId/credit` (`authenticate, requireAdmin`), mounted with `router.use(createWalletRouter(container.walletService))` in `routes/index.ts`.
  - `ContainerOverrides` gains `walletLedger?: WalletLedgerPort`, `walletService?: WalletService`; `Container` gains `walletService`.
- Rules:
  - `amount` is an integer in 1–100,000,000, otherwise `400 VALIDATION_ERROR`.
  - `note` is optional, ≤ 200 chars, stored as the transaction `description`.
  - Unknown or invalid `userId` returns `404 USER_NOT_FOUND`.
  - Posting key is `credit:${randomUUID()}`, with reference `{ kind: 'admin_credit', id: <new ObjectId> }`.
  - `page` defaults to 1 and `limit` to 20 (max 100); transactions sort newest first.
  - A user with no wallet yet gets one with balance 0.

- [ ] **Step 1: Write the failing tests** `tests/wallet-api.test.ts` (replica set, `createApp()`, tokens via `jwt.sign({ userId, role }, env.jwtAccessSecret)`):
```ts
it('credits a user and shows it in their wallet', async () => {
  const res = await request(app).post(`/api/v1/admin/wallets/${userId}/credit`).set(auth(adminId, 'ADMIN')).send({ amount: 500_000, note: 'Nạp thử' });
  expect(res.status).toBe(201);
  expect(body(res)).toMatchObject({ amount: 500_000, balance: 500_000 });
  const me = await request(app).get('/api/v1/wallets/me').set(auth(userId, 'USER'));
  expect(me.status).toBe(200);
  expect(body(me)).toMatchObject({ balance: 500_000, currency: 'VND', total: 1 });
  expect(body(me).transactions[0]).toMatchObject({ amount: 500_000, type: 'credit', description: 'Nạp thử' });
});
it('returns an empty wallet for a new user', async () => {
  expect(body(await request(app).get('/api/v1/wallets/me').set(auth(userId, 'USER')))).toMatchObject({ balance: 0, transactions: [] });
});
// Review Focus #5
it.each([
  ['unknown user', () => new mongoose.Types.ObjectId().toString(), { amount: 1000 }, 'ADMIN', 404],
  ['fractional amount', () => userId, { amount: 10.5 }, 'ADMIN', 400],
  ['zero amount', () => userId, { amount: 0 }, 'ADMIN', 400],
  ['too large', () => userId, { amount: 100_000_001 }, 'ADMIN', 400],
  ['user token', () => userId, { amount: 1000 }, 'USER', 403],
])('rejects credit: %s', async (_n, target, payload, role, status) => {
  const res = await request(app).post(`/api/v1/admin/wallets/${target()}/credit`).set(auth(actorFor(role), role)).send(payload);
  expect(res.status).toBe(status);
  expect(await WalletTransaction.countDocuments()).toBe(0);
});
```
Before writing the test, check the response envelope shape in `docs/api-conventions.md` and use it. `body()` above stands for that unwrapping.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the service, validation, controller, router and wiring.
- [ ] **Step 4: Run `npm test`, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): add wallet summary and admin credit endpoints`).

---

### Task 5: Rental data model, ports, adapters and repository

**Files:**
- Modify: `src/models/rental-order.model.ts`, `src/models/toy.model.ts`, `src/models/dispute.model.ts` (add `IDispute` typing only), `src/integrations/cloudinary/default-storages.ts`
- Create: `src/interfaces/rental-order.ports.ts`, `src/integrations/events/rental-order-notifier.ts`, `src/repositories/rental-order.repository.ts`, `tests/helpers/rental-fixtures.ts`
- Modify: `src/types/rental-order.types.ts` (DTOs)
- Test: `tests/rental-order-repository.test.ts`

**Interfaces:**
- `IRentalOrder` matches the spec "Data model" block. `status` defaults to `'PENDING'` with an enum of `rentalOrderStatuses`. `timer.kind` uses an enum of `rentalTimerKinds`. Photos are `{ url, publicId }[]`. Top-level `rentalFee`/`depositAmount` are removed. `IToy` gains `bookingVersion: number` (default 0).
- Before removing `rentalFee`/`depositAmount`, grep the existing code and tests for uses and update them.
- `interfaces/rental-order.ports.ts`:
  - `type RentalPhotoStorage = ToyImageStorage`
  - `interface RentalNotification { userId: string; title: string; body: string }`; `interface RentalNotifier { notify(n: RentalNotification): Promise<void> }` (adapters swallow errors; type `'RENTAL_ORDER'`)
  - `interface Clock { now(): Date }`; `const systemClock: Clock`
  - `interface RentalSettingsProvider { getRentalSettings(): Promise<RentalSettings> }`
- `createDefaultRentalPhotoStorage(): RentalPhotoStorage` follows `createDefaultToyImageStorage`, with folder `toyflow/rentals`.
- `class NotificationRentalNotifier implements RentalNotifier` writes `Notification` with `type: 'RENTAL_ORDER'`.
- `class RentalOrderRepository`:
  - `findOccupied(toyId: string, from: Date, to: Date, session?: ClientSession): Promise<RentalPeriod[]>` — non-terminal orders with `startDate ≤ to` and `endDate ≥ from`, sorted by start
  - `listForParty(userId: string, role: 'renter' | 'owner', status: RentalOrderStatus | undefined, page: number, limit: number): Promise<{ items: RentalOrderDoc[]; total: number }>` — newest first
  - `findDue(now: Date, limit: number): Promise<{ id: string; kind: RentalTimerKind }[]>` — `timer.dueAt ≤ now`, oldest due first
  - `generateCode(now: Date): string` — `RO` + `yyMMdd` (VN date) + 6 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
- Types (`rental-order.types.ts`):
  - `RentalOrderDoc = HydratedDocument<IRentalOrder>` (exported from `rental-order.model.ts`)
  - `RentalOrderDto`: `id`, `code`, `toyId`, `renterId`, `ownerId`, `period: DateRange`, `pricing: RentalPricing`, `status`, `timer?: { kind; dueAt }`, `rejectionReason?`, `handover?`, `rentalStartedAt?`, `returnInfo?`, `settlement?`, `createdAt`, `updatedAt`
  - `RentalOrderDetailDto = RentalOrderDto & { renter?: { fullName; avatar?; trustScore?; verified: boolean } }`
  - `RentalHistoryEntryDto { oldStatus?; newStatus; changedBy; notes?; occurredAt }`
  - `RentalQuoteDto { available: boolean; pricing: RentalPricing; conflicts: DateRange[] }`
- `tests/helpers/rental-fixtures.ts` produces:
  - `createUser(overrides?)` — verified by default
  - `createRentToy(ownerId, overrides?)` — `priceOrRate 50_000`, `depositPrice 200_000`, `status 'active'`, `listingType 'rent'`, one image
  - `authHeader(userId, role?)`
  - `class FakeClock implements Clock { constructor(iso: string); set(iso: string); advanceHours(h: number) }`
  - `fakePhotoStorage()` → `{ storage, uploaded: string[], deleted: string[] }`
  - `fakeNotifier()` → `{ notifier, sent: RentalNotification[] }`
  - `fund(userId, amount)` — credits via `WalletLedgerRepository` and `withTransaction`
  - `buildRentalApp(clock)` — `createApp` with the fakes; returns the fakes too

- [ ] **Step 1: Write the failing test** `tests/rental-order-repository.test.ts` (replica set):
```ts
it('returns only calendar-holding orders that overlap', async () => {
  // seed orders for one toy: PENDING 11-05..11-07, REJECTED 11-08..11-09, DISPUTING 11-20..11-21, other toy PENDING 11-05..11-07
  const occupied = await repo.findOccupied(toyId, d('2026-11-01'), d('2026-11-30'));
  expect(occupied.map((p) => formatDateOnly(p.startDate))).toEqual(['2026-11-05', '2026-11-20']);
  expect(await repo.findOccupied(toyId, d('2026-11-08'), d('2026-11-19'))).toEqual([]);
});
it('lists by party role and status, newest first', async () => { /* renter sees own orders; owner sees received; status filter narrows */ });
it('finds due timers oldest first', async () => {
  // orders with timer.dueAt at 10:00, 09:00 and 12:00; findDue(11:00, 100)
  expect((await repo.findDue(new Date('2026-11-01T11:00:00Z'), 100)).map((x) => x.kind)).toEqual(['PAYMENT', 'OWNER_RESPONSE']);
});
it('generates codes in the documented format', () => {
  expect(repo.generateCode(new Date('2026-11-01T17:30:00Z'))).toMatch(/^RO261102[A-HJ-NP-Z2-9]{6}$/);
});
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** models, ports, adapters, repository and fixtures.
- [ ] **Step 4: Run `npm test`, expect PASS** (including the existing toy-catalog and listing tests, since the model changed); typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): extend rental order model and add rental ports`).

---

### Task 6: UC06 quote and create, service skeleton and router

**Files:**
- Create: `src/services/rental-order.service.ts`, `src/validations/rental-order.validation.ts`, `src/controllers/rental-order.controller.ts`, `src/routes/rental-order.routes.ts`
- Modify: `src/container.ts`, `src/routes/index.ts`
- Test: `tests/rental-create.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `interface RentalOrderServiceDeps { ledger: WalletLedgerPort; photos: RentalPhotoStorage; notifier: RentalNotifier; clock: Clock; settings: RentalSettingsProvider; repository: RentalOrderRepository }`
  - `class RentalOrderService { constructor(deps: RentalOrderServiceDeps); quote(actor: RequestActor, input: RentalPeriodInput): Promise<RentalQuoteDto>; create(actor: RequestActor, input: RentalPeriodInput): Promise<RentalOrderDto>; }` with `RentalPeriodInput { toyId: string; startDate: string; endDate: string }`
  - private `transition(params: TransitionParams): Promise<RentalOrderDoc>` used from Task 7 on:
    - `TransitionParams { orderId: string; from: RentalOrderStatus; to: RentalOrderStatus; changedBy: string; note?: string; set?: Record<string, unknown>; unset?: string[]; filter?: Record<string, unknown>; beforeUpdate?: (order: RentalOrderDoc, session: ClientSession) => Promise<void> }`
    - Inside `withTransaction`: load the order with `{ _id, status: from, ...filter }` in the session. If nothing matches, throw `409 INVALID_RENTAL_TRANSITION`.
    - Run `beforeUpdate`, then `findOneAndUpdate` with the same filter.
    - Insert `OrderStatusHistory` (`orderType: 'RENTAL'`).
    - Return the updated doc. `$unset: { timer: 1 }` is included unless `set` contains `timer`.
  - private `notifyParty(order, to: 'renter' | 'owner', title: string, body: string)` — awaited after commit, never throws.
  - private `loadForParty(actor, orderId, role: 'renter' | 'owner' | 'any'): Promise<RentalOrderDoc>` — invalid id or non-party gives `404 RENTAL_NOT_FOUND`; a party with the wrong role gives `403 FORBIDDEN_RENTAL_ACTION`.
  - `createRentalOrderRouter(service: RentalOrderService): Router`, mounted at `/rentals` with `authenticate, requireActor`. Routes in this task: `POST /quote`, `POST /`.
  - `ContainerOverrides` gains `rentalPhotoStorage?`, `rentalNotifier?`, `clock?`, `rentalSettings?`, `rentalOrderService?`; `Container` gains `rentalOrderService`.
- Create algorithm, in one `withTransaction`:
  1. `Toy.updateOne({ _id: toyId }, { $inc: { bookingVersion: 1 } }, { session })`
  2. `repository.findOccupied(toyId, start, end, session)`
  3. If occupied, throw `409 RENTAL_DATES_UNAVAILABLE` with `details: { conflicts: DateRange[], suggestion: DateRange | null }`. The suggestion uses `suggestFreeRange` over the whole window from `vnToday(now)` to `vnToday(now) + bookingWindowDays − 1`.
  4. Insert the order: `PENDING`, `pricing` from `quotePricing`, `timer { kind: 'OWNER_RESPONSE', dueAt: ownerResponseDue(now, start, s) }`, `code` from `generateCode`.
  5. Insert the history row with `oldStatus` unset.

  UC06 checks 1–5 run before the transaction, in the spec's order. Then notify the Owner.

- [ ] **Step 1: Write the failing tests** `tests/rental-create.test.ts` (replica set, `buildRentalApp(new FakeClock('2026-11-01T03:00:00Z'))`):
```ts
const create = (token, body) => request(app).post('/api/v1/rentals').set(token).send(body);
const body35 = { toyId, startDate: '2026-11-05', endDate: '2026-11-07' };
it('quotes without writing', async () => {
  const res = await request(app).post('/api/v1/rentals/quote').set(renterAuth).send(body35);
  expect(res.status).toBe(200);
  expect(unwrap(res)).toMatchObject({ available: true, conflicts: [], pricing: { rentalFee: 150_000, platformFee: 15_000, totalPayable: 350_000 } });
  expect(await RentalOrder.countDocuments()).toBe(0);
});
it('creates a pending order holding the calendar', async () => {
  const res = await create(renterAuth, body35);
  expect(res.status).toBe(201);
  expect(unwrap(res)).toMatchObject({ status: 'PENDING', period: { startDate: '2026-11-05', endDate: '2026-11-07' }, timer: { kind: 'OWNER_RESPONSE', dueAt: '2026-11-02T03:00:00.000Z' } });
  expect(unwrap(res).code).toMatch(/^RO261101/);
  expect(await OrderStatusHistory.countDocuments({ newStatus: 'PENDING' })).toBe(1);
  expect(notifier.sent.map((n) => n.userId)).toEqual([ownerId]);
  const avail = await request(app).get(`/api/v1/toys/${toyId}/availability?from=2026-11-01&to=2026-11-30`);
  expect(JSON.stringify(avail.body)).toContain('2026-11-05');
});
it('blocks renting own listing, unverified users and low trust', async () => {
  expect(errorOf(await create(ownerAuth, body35)).code).toBe('CANNOT_RENT_OWN_LISTING');
  // unverified renter → 403 USER_NOT_VERIFIED; trust.score 29 → 403 RENTER_RESTRICTED; trust.score 30 → 201
});
it('rejects inactive, sell and missing toys with 404 TOY_NOT_FOUND', async () => {});
it('rejects overlapping dates with conflicts and a suggestion', async () => {
  await create(renterAuth, body35);
  const res = await create(otherRenterAuth, { toyId, startDate: '2026-11-06', endDate: '2026-11-08' });
  expect(res.status).toBe(409);
  expect(errorOf(res)).toMatchObject({ code: 'RENTAL_DATES_UNAVAILABLE', details: { conflicts: [{ startDate: '2026-11-05', endDate: '2026-11-07' }], suggestion: { startDate: '2026-11-01', endDate: '2026-11-03' } } });
});
// Review Focus #3
it('allows back-to-back bookings but not a shared day', async () => {
  await create(renterAuth, body35);
  expect((await create(otherRenterAuth, { toyId, startDate: '2026-11-08', endDate: '2026-11-09' })).status).toBe(201);
  expect((await create(thirdRenterAuth, { toyId, startDate: '2026-11-07', endDate: '2026-11-07' })).status).toBe(409);
});
it('lets exactly one of two concurrent overlapping requests win', async () => {
  const [a, b] = await Promise.all([create(renterAuth, body35), create(otherRenterAuth, body35)]);
  expect([a.status, b.status].sort()).toEqual([201, 409]);
  expect(await RentalOrder.countDocuments({ toyId })).toBe(1);
});
```
Before writing these, read `docs/api-conventions.md` for the success and error envelopes and implement `unwrap`/`errorOf` to match.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the service skeleton with `quote`/`create`/`transition`/`loadForParty`/`notifyParty`, plus validation, controller, router and wiring. Validation fails with `400 VALIDATION_ERROR` when `toyId` is not an ObjectId or a date fails `parseDateOnly`.
- [ ] **Step 4: Run `npm test`, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): create rental requests with calendar hold (UC06)`).

---

### Task 7: UC07 review, plus list, detail and history

**Files:** Modify the service, controller and router from Task 6. Test: `tests/rental-review.test.ts`.

**Interfaces:**
- Produces on `RentalOrderService`:
  - `list(actor, query: { role: 'renter' | 'owner'; status?: RentalOrderStatus; page: number; limit: number }): Promise<{ items: RentalOrderDto[]; total; page; limit }>`
  - `get(actor, orderId): Promise<RentalOrderDetailDto>`
  - `history(actor, orderId): Promise<RentalHistoryEntryDto[]>` (by `occurredAt` ascending)
  - `accept(actor, orderId): Promise<RentalOrderDto>`
  - `reject(actor, orderId, reason: string): Promise<RentalOrderDto>`
- Routes: `GET /`, `GET /:id`, `GET /:id/history`, `POST /:id/accept`, `POST /:id/reject`.
- `accept` sets `timer { kind: 'PAYMENT', dueAt: paymentDue(now, startDate, s) }` and notifies the Renter.
- `reject` validates `reason` after trim as 5–500 chars, sets `rejectionReason`, unsets the timer and notifies the Renter.
- `get` adds `renter` only when the actor is the Owner. `role` query is required (`renter|owner`, else 400). `limit` defaults to 20, max 100.

- [ ] **Step 1: Write the failing tests:**
  - `accept moves PENDING → ACCEPTED with a 12h payment timer`: dueAt `2026-11-01T15:00:00.000Z` for a booking created at `2026-11-01T03:00Z` for 11-05; one new history row; renter notified.
  - `reject requires a reason and releases the calendar`: `reason: 'abc'` gives 400. A valid reason gives `REJECTED` with `rejectionReason` set and no timer. A new booking on the same dates then returns 201.
  - `only the owner can review`: renter accept gives `403 FORBIDDEN_RENTAL_ACTION`; stranger gives `404 RENTAL_NOT_FOUND`; malformed id gives 404.
  - `cannot accept twice`: second accept gives `409 INVALID_RENTAL_TRANSITION`.
  - `owner detail shows renter trust, renter detail does not`: `detail.renter` is `{ fullName, trustScore: 80, verified: true }` for the owner and `undefined` for the renter.
  - `list filters by role and status`: renter `role=renter` sees 1, owner `role=owner&status=PENDING` sees 1, `role=owner&status=ACCEPTED` sees 0.
  - `history lists transitions in order`: `['PENDING', 'ACCEPTED']`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): owner review and rental order queries (UC07)`).

---

### Task 8: UC08 pay into escrow

**Files:** Modify the service, controller and router. Test: `tests/rental-pay.test.ts`.

**Interfaces:**
- Produces: `RentalOrderService.pay(actor, orderId): Promise<RentalOrderDto>`; route `POST /:id/pay`.
- Uses `transition({ from: 'ACCEPTED', to: 'PAID', filter: { 'timer.dueAt': { $gt: now } }, beforeUpdate })`, where `beforeUpdate` posts `rental:<orderId>:pay` with entries renter `−totalPayable`, escrow `+totalPayable` and reference `{ kind: 'rental_order', id }`. The Owner is notified.
- If the filter fails because the deadline passed while the status is still `ACCEPTED`, return `409 INVALID_RENTAL_TRANSITION`. Same code as any other failed transition.

- [ ] **Step 1: Write the failing tests:**
  - `pays from wallet into escrow`: fund renter 400_000 → pay → status `PAID`, renter balance 50_000, escrow balance 350_000, sum of balances 0, timer unset, owner notified.
  - `exact balance is enough` (Review Focus #1): fund exactly 350_000 → 200, renter balance 0.
  - `insufficient balance suggests top-up`: fund 100_000 → `409 INSUFFICIENT_BALANCE`, `details { required: 350_000, balance: 100_000, shortfall: 250_000 }`, order still `ACCEPTED`, no `WalletTransaction` with `postingKey` `rental:<id>:pay`.
  - `rejects payment after the deadline`: `clock.set('2026-11-01T15:00:00Z')` (equals dueAt) → 409, balances unchanged.
  - `only the renter can pay`: owner gets 403.
  - `cannot pay twice`: second pay gets 409, renter debited once.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): pay rental orders into escrow (UC08)`).

---

### Task 9: UC09 handover (ship and receive)

**Files:**
- Modify: `src/middlewares/upload.middleware.ts` — extract `imageArrayUpload(fieldName: string): RequestHandler` from `toyImageUpload` (same limits and messages); keep `export const toyImageUpload = imageArrayUpload('images')`; add `export const rentalPhotoUpload = imageArrayUpload('photos')`.
- Modify: the service, controller and router.
- Test: `tests/rental-handover.test.ts`

**Interfaces:**
- Produces:
  - `ship(actor, orderId, files: Express.Multer.File[]): Promise<RentalOrderDto>`
  - `receive(actor, orderId, files): Promise<RentalOrderDto>`
  - private `uploadPhotos(files): Promise<ToyImage[]>` — 1–10 files, `validateToyImage` each, upload, and delete already-uploaded assets on a mid-upload failure
  - private `withUploadedPhotos<T>(files, work: (photos: ToyImage[]) => Promise<T>): Promise<T>` — deletes the photos if `work` throws, then rethrows
  - Routes `POST /:id/ship` and `POST /:id/receive` with `rentalPhotoUpload`
- `ship` runs `PAID → SHIPPING` with `handover.ownerPhotos` and `handover.shippedAt = now`, sets `timer { RECEIPT_CONFIRM, receiptDue(now) }`, and notifies the Renter. The notification body mentions the photo count.
- `receive` runs `SHIPPING → IN_USE` with `handover.renterPhotos`, `handover.receivedAt`, `handover.autoConfirmed = false` and `rentalStartedAt = now`, sets `timer { RETURN_REMINDER, returnReminderDue(endDate, now) }`, and notifies the Owner.
- Role and party checks run **before** upload, so a 403/404 uploads nothing. Status is checked inside the transaction, so a 409 after upload triggers deletion.
- Also produce `autoConfirmReceipt(orderId: string): Promise<void>` for Task 12: `SHIPPING → IN_USE` with filter `{ 'timer.kind': 'RECEIPT_CONFIRM', 'timer.dueAt': { $lte: now } }`, `changedBy: SYSTEM_ACTOR_ID`, note `system:RECEIPT_CONFIRM`, `autoConfirmed: true`, `rentalStartedAt = now`, same next timer. Both parties are notified.

- [ ] **Step 1: Write the failing tests** (paid order fixture; multipart via `.attach('photos', JPEG, 'a.jpg')` using the 6-byte JPEG header from `tests/toy-listing-api.test.ts`):
  - `owner ships with photos`: `SHIPPING`, 2 owner photos stored, `timer { RECEIPT_CONFIRM, dueAt: now+48h }`, renter notified.
  - `ship requires 1–10 valid photos`: none → 400; 11 → 400 `INVALID_IMAGE_UPLOAD`; text file → 400; status unchanged.
  - `renter confirms receipt and the rental starts`: `IN_USE`, `rentalStartedAt` = clock now, `timer.kind` `RETURN_REMINDER`, dueAt `2026-11-06T17:00:00.000Z` for endDate 11-07.
  - `wrong role uploads nothing`: renter calls ship → 403, `uploaded` is empty.
  - `photos are cleaned up when the transition fails` (Review Focus #4): owner ships twice → second returns 409, and the second call's publicIds are in `deleted`; the order keeps the first photos only.
  - `autoConfirmReceipt only fires when due`: before 48h it has no effect; at 48h it gives `IN_USE` with `autoConfirmed: true` and a history note `system:RECEIPT_CONFIRM` with `changedBy` `SYSTEM_ACTOR_ID`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`, expect PASS** (including the existing toy-listing upload tests after the middleware refactor); typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): rental handover with condition photos (UC09)`).

---

### Task 10: UC10 request return with late fee

**Files:** Modify the service, validation, controller and router. Test: `tests/rental-return.test.ts`.

**Interfaces:**
- Produces: `requestReturn(actor, orderId, files, note: string | undefined): Promise<RentalOrderDto>`; route `POST /:id/return` with `rentalPhotoUpload`.
- `IN_USE → RETURNING` sets `returnInfo { photos, note, requestedAt: now, lateDays, lateFee }` from `computeLateFee({ endDate, dailyRate: pricing.dailyRate, depositAmount: pricing.depositAmount }, now, s)`, sets `timer { SETTLEMENT, settlementDue(now) }`, and notifies the Owner. The body states the late fee when it is > 0.
- `note` is optional, trimmed, ≤ 500 chars, else 400.

- [ ] **Step 1: Write the failing tests:**
  - `on-time return has no late fee`: clock `2026-11-07T10:00:00Z` gives `RETURNING`, `lateDays 0`, `lateFee 0`, `timer { SETTLEMENT, dueAt: now+72h }`.
  - `late return charges rounded-up days`: clock `2026-11-09T03:00:00Z` gives `lateDays 2`, `lateFee 100_000`.
  - `late fee never exceeds the deposit`: clock `2026-11-12T03:00:00Z` gives `lateFee 200_000`.
  - `note over 500 chars is rejected`: 400; status stays `IN_USE`; photos deleted.
  - `only the renter can return and only from IN_USE`: owner gets 403; second return gets 409.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): rental return with late fee (UC10)`).

---

### Task 11: UC11 settle (GOOD or DAMAGED)

**Files:** Modify the service, validation, controller and router. Test: `tests/rental-settle.test.ts`.

**Interfaces:**
- Produces: `settle(actor, orderId, input: { result: 'GOOD' | 'DAMAGED'; description?: string }, files): Promise<RentalOrderDto>`; route `POST /:id/settle` with `rentalPhotoUpload`. The route must not require photos for `GOOD`, so the photo count is enforced in the service.
- Produces for Task 12: `autoSettle(orderId: string): Promise<void>` — the GOOD path with filter `{ 'timer.kind': 'SETTLEMENT', 'timer.dueAt': { $lte: now } }`, system actor, `autoSettled: true`.
- **GOOD:** `RETURNING → COMPLETED`. `beforeUpdate` posts `rental:<id>:settle` per the spec "Money flows" table, using `returnInfo.lateFee` (L) and `pricing` (R, D, F). Sets `settlement { result: 'GOOD', settledAt, autoSettled }`. Notifies both parties.
- **DAMAGED:**
  - Input: `description` 10–1000 chars after trim, 1–10 photos, else 400.
  - `RETURNING → DISPUTING`. `beforeUpdate` creates the `Dispute` in the session: `code` `DP` + same suffix scheme as `generateCode`, `orderType 'rental_order'`, `claimantId owner`, `respondentId renter`, `reason 'DAMAGED_ON_RETURN'`, `description`, `status 'open'`.
  - Sets `settlement { result: 'DAMAGED', evidencePhotos, description, settledAt, disputeId }`. No posting.
  - Notifies the Renter, and every `User` with `role: 'ADMIN'`.
- Any other `result` value returns 400.

- [ ] **Step 1: Write the failing tests** (full flow fixture to `RETURNING`, renter funded 350_000):
  - `good condition settles money`: `COMPLETED`; owner 135_000, platform 15_000, renter 200_000, escrow 0, sum 0; 4 transactions with postingKey `rental:<id>:settle`.
  - `good condition with late fee`: return at `2026-11-09T03:00Z` → owner 235_000, renter 100_000, platform 15_000.
  - `zero deposit omits zero entries` (Review Focus #2): toy without `depositPrice`, return 2 days late → owner 135_000, platform 15_000, renter 0, no transaction with `amount: 0`, and the posting has 3 entries.
  - `damaged opens a dispute and holds escrow`: `DISPUTING`, escrow 350_000, one `Dispute` with `reason 'DAMAGED_ON_RETURN'` and `status 'open'`, `settlement.disputeId` set, renter and admin notified, owner balance 0.
  - `damaged requires evidence and description`: no photos → 400; description `'hỏng'` → 400; status stays `RETURNING`; photos deleted when the description is the failing part.
  - `only the owner settles, once`: renter gets 403; second settle gets 409; balances unchanged by the second call.
  - `autoSettle completes as GOOD after 72h`: before due nothing changes; at due `COMPLETED`, `autoSettled: true`, balances as in the first test.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; typecheck; lint.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): settle returned rentals or open dispute (UC11)`).

---

### Task 12: Timer service and scheduler

**Files:**
- Modify: `src/services/rental-order.service.ts`
- Create: `src/services/rental-timer.service.ts`
- Modify: `src/container.ts`, `src/app.ts`, `src/server.ts`, `src/config/env.ts`
- Test: `tests/rental-timer.test.ts`

**Interfaces:**
- Produces on `RentalOrderService` (all system-actor, all filtered on `timer.kind` and `timer.dueAt ≤ now`, no-op when the filter matches nothing):
  - `expire(orderId: string, kind: 'OWNER_RESPONSE' | 'PAYMENT'): Promise<void>` — `PENDING`/`ACCEPTED → EXPIRED`, notifies both parties
  - `remindReturn(orderId: string): Promise<void>` — `IN_USE` with `RETURN_REMINDER`: notify the Renter; set `timer { OVERDUE, rentalEnd(endDate) }`; no status change and no history row
  - `remindOverdue(orderId: string): Promise<void>` — `IN_USE` with `OVERDUE`: notify both parties; set `lastReminderAt = now` and `timer.dueAt = previous dueAt + 24h`
- Uses `autoConfirmReceipt` (Task 9) and `autoSettle` (Task 11).
- `class RentalTimerService { constructor(rentals: RentalOrderService, repository: RentalOrderRepository, clock: Clock, logger?: Pick<Console, 'error'>); runDue(): Promise<{ processed: number; failed: number }> }` — `findDue(now, 100)`, dispatch by kind, catch and log each failure.
- `startRentalScheduler(timer: RentalTimerService, intervalMs = 60_000): () => void`, exported from `rental-timer.service.ts`. It skips a tick while the previous one is still running and returns a stop function.
- `createApp(overrides?: ContainerOverrides, container: Container = createContainer(overrides))`. `Container` gains `rentalTimerService`.
- `server.ts` builds the container, passes it to `createApp`, and starts the scheduler when `env.rentalSchedulerEnabled`. Shutdown calls the stop function.
- `env.rentalSchedulerEnabled = process.env.RENTAL_SCHEDULER_ENABLED === 'true'`.

- [ ] **Step 1: Write the failing tests** (`FakeClock`, call `runDue()` directly):
  - `expires unanswered requests after 24h and frees the dates`: create at `2026-11-01T03:00Z`; `runDue` at +23h → processed 0; at +24h → `EXPIRED`, history note `system:OWNER_RESPONSE`, a new booking on the same dates returns 201.
  - `expires unpaid orders after 12h`: accept, advance 12h, `runDue` → `EXPIRED`; then pay → 409.
  - `auto-confirms receipt after 48h`.
  - `reminds before the end and then daily when overdue`: in use, endDate 11-07. Clock `2026-11-06T17:00Z` → renter notified and timer `OVERDUE` at `2026-11-07T17:00Z`. At `2026-11-07T17:00Z` → both notified, next dueAt `2026-11-08T17:00Z`. Still `IN_USE`, no new history rows.
  - `auto-settles after 72h`.
  - `one failing order does not stop the batch`: stub `rentals.expire` to throw for one id → `{ processed: 1, failed: 1 }`, logger called once.
  - `running twice is harmless`: after one `runDue`, a second call at the same time has processed 0 and the balances are unchanged.
  - `scheduler does not overlap ticks`: with vitest fake timers and a `runDue` that resolves slowly, advancing 3 intervals calls it once until it resolves.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`, expect PASS**; typecheck; lint; `npm run build`.
- [ ] **Step 5: Print commit commands for the user** (`feat(server): rental timers and scheduler`).

---

### Task 13: Documentation and environment

**Files:**
- Create: `docs/api/rentals.md`, `docs/api/wallets.md` (follow `docs/api/toys.md` structure: endpoint, auth, request, response, errors)
- Modify: `docs/models.md` (RentalOrder, Wallet, WalletTransaction, OrderStatusHistory, Dispute, Notification and SystemSetting are now "used by"), `docs/backend-architecture.md` (replace the `[NEEDS CONFIRMATION]` guardrail line with a pointer to the spec and the timer table; note `withTransaction` and the replica-set requirement), `README.md`, `.env.example` (`MONGODB_URI=mongodb://127.0.0.1:27017/toyflow?replicaSet=rs0`, `RENTAL_SCHEDULER_ENABLED=true`, with the `mongod --replSet rs0` / `rs.initiate()` steps).

- [ ] **Step 1: Write the docs.** Every error code in the spec must appear in `rentals.md`. A curl example for Admin credit goes in `wallets.md`.
- [ ] **Step 2: Verify:** `npm run typecheck && npm run lint && npm test && npm run build` all pass. Grep: `grep -rn "NEEDS CONFIRMATION" src/constants/rental-order-status.ts docs/backend-architecture.md` returns no rental-related line.
- [ ] **Step 3: Print commit commands for the user** (`docs(server): document rental flow and wallet APIs`), plus the force-add for the plan and spec:
```bash
git add -f docs/superpowers/specs/2026-10-27-uc06-uc11-rental-flow-backend-design.md docs/superpowers/plans/2026-10-27-uc06-uc11-rental-flow-backend.md
```
