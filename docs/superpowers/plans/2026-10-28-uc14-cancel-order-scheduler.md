# UC14 Cancel Order & Shared Order Scheduler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the rental-only scheduler with one shared order-timer job, and let Renter/Owner cancel rental orders under the UC14 status policy with escrow refunds.

**Architecture:** Each order domain exposes a `DueTimerSource`; one `startIntervalJob('order-timers', …)` runs all sources. Cancellation is a pure policy function (`decideRentalCancel`) plus a `RentalOrderService.cancel` that goes through the existing `transition()` (status-conditional update + ledger posting in one transaction).

**Tech Stack:** Node.js, TypeScript, Express, Mongoose (replica-set transactions), Vitest + supertest, mongodb-memory-server.

**Spec:** `docs/superpowers/specs/2026-10-28-uc14-cancel-order-scheduler-design.md`

## Global Constraints

- Branch `feature/uc14-cancel-order-scheduler`, created from `develop` after `feature/uc06-uc11-rental-flow-backend` has been merged into it.
- All paths below are relative to `server/`. Run commands from `server/`.
- Do not commit. Each "Commit" step means: stage nothing, print the `git add` / `git commit` commands for the user to run (user rule: the assistant never commits).
- Code style follows the surrounding rental code: Vietnamese user-facing messages and comments, `AppError(status, code, message)`, `.js` import suffixes, CRLF files stay CRLF.
- Durations are hours. Setting keys: `rental.cancelFeeRate` (default `0.2`, valid `0..1`), `purchase.sellerResponseHours` (24), `purchase.buyerAutoCompleteHours` (72).
- Ledger amounts: `totalPayable = rentalFee + depositAmount` (platform fee is taken from the Owner share at settlement, the Renter never pays it). Cancel posting key: `rental:<orderId>:cancel`.
- Error codes: `RENTAL_CANCEL_USE_REJECT` (409), `RENTAL_CANCEL_NOT_ALLOWED` (409), `INVALID_RENTAL_TRANSITION` (409), `VALIDATION_ERROR` (400), `RENTAL_NOT_FOUND` (404).
- Env: `ORDER_TIMERS_JOB_ENABLED` (default on, off when `NODE_ENV=test`), `ORDER_TIMERS_JOB_INTERVAL_MINUTES` (default 1), `RENTAL_SCHEDULER_ENABLED=false` also disables the job.
- Integration tests use `tests/helpers/replset.ts` (`startReplSet`, `stopReplSet`, `resetDatabase`) and `tests/helpers/rental-fixtures.ts` (`buildRentalApp`, `FakeClock`, `createUser`, `createRentToy`, `fund`, `authHeader`). Fixture toy: 50 000/day, deposit 200 000; a 3-day order 2026-11-05..07 has `rentalFee` 150 000, `totalPayable` 350 000; default clock `2026-11-01T03:00:00Z`.

## Review Focus

1. Reason that is only whitespace → 400, never stored as an empty reason (Task 4 test `rejects blank reason`).
2. Renter cancels a `PAID` order exactly at `startOfRental(startDate)` (2026-11-04T17:00:00Z for start 2026-11-05) → fee 0; one millisecond earlier → fee charged (Task 3 tests on the boundary).
3. Renter cancels an `ACCEPTED` order after its payment deadline but before the scheduler ran → `CANCELLED`, and a later `runDue` leaves it `CANCELLED` (Task 4 test `cancel wins over an overdue PAYMENT timer`).
4. Stored `rental.cancelFeeRate` of `"1.5"` or `"-1"` → default 0.2 is used, never a fee above the rental fee (Task 1 test).
5. Same cancel request sent twice in sequence → second gets 409 `INVALID_RENTAL_TRANSITION`, balances unchanged by the second call (Task 4 test `second cancel is rejected`).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/services/system-setting.service.ts` | generic `getNumbers`; `getRentalSettings` delegates to it |
| `src/constants/order-timing.ts` (new) | purchase timing keys and defaults for the UC12/UC13 owner |
| `src/jobs/due-timer-source.ts` (new) | `DueTimerSource` interface + `runDueSources` |
| `src/jobs/order-timers.job.ts` (new) | `startOrderTimersJob` on top of `startIntervalJob` |
| `src/types/order-cancel.types.ts` (new) | `CancelActorRole`, `CancelDecision`, `splitCancelRefund` (shared with purchase) |
| `src/services/rental-cancel-policy.ts` (new) | pure `decideRentalCancel` |
| `src/services/rental-order.service.ts` | `cancel(actor, orderId, reason)` |
| `src/models/rental-order.model.ts`, `src/types/rental-order.types.ts`, `src/services/rental-order.mapper.ts` | `cancellation` field, `cancelFeeRate` setting |
| `src/validations/rental-order.validation.ts`, `src/controllers/rental-order.controller.ts`, `src/routes/rental-order.routes.ts` | `POST /rentals/:id/cancel` |

---

### Task 1: Generic numeric settings, `cancelFeeRate`, purchase timing keys

**Files:**
- Modify: `src/services/system-setting.service.ts`
- Modify: `src/types/rental-order.types.ts` (`RentalSettings`, `DEFAULT_RENTAL_SETTINGS`)
- Create: `src/constants/order-timing.ts`
- Test: `tests/system-setting.test.ts`

**Interfaces:**
- Produces: `SystemSettingService.getNumbers<T extends Record<string, number>>(prefix: string, defaults: T, max?: Partial<Record<keyof T, number>>): Promise<T>`; `RentalSettings.cancelFeeRate: number`; `PURCHASE_TIMING_PREFIX = 'purchase'`, `DEFAULT_PURCHASE_TIMINGS = { sellerResponseHours: 24, buyerAutoCompleteHours: 72 }` and type `PurchaseTimings`.

- [ ] **Step 1: Write the failing tests** in `tests/system-setting.test.ts`

```ts
it('defaults cancelFeeRate to 0.2', async () => {
  expect((await new SystemSettingService().getRentalSettings()).cancelFeeRate).toBe(0.2);
});

it('falls back to the default for a cancelFeeRate above 1 or below 0', async () => {
  await SystemSetting.create([{ key: 'rental.cancelFeeRate', value: '1.5' }]);
  expect((await new SystemSettingService().getRentalSettings()).cancelFeeRate).toBe(0.2);
  await SystemSetting.updateOne({ key: 'rental.cancelFeeRate' }, { value: '-1' });
  expect((await new SystemSettingService().getRentalSettings()).cancelFeeRate).toBe(0.2);
});

it('getNumbers reads any prefix with defaults', async () => {
  await SystemSetting.create([{ key: 'purchase.sellerResponseHours', value: '6' }]);
  const t = await new SystemSettingService().getNumbers('purchase', DEFAULT_PURCHASE_TIMINGS);
  expect(t).toEqual({ sellerResponseHours: 6, buyerAutoCompleteHours: 72 });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/system-setting.test.ts` — Expected: FAIL (`cancelFeeRate` undefined, `getNumbers` not a function).

- [ ] **Step 3: Implement.** `getNumbers` keeps the current parsing rule (finite, `>= 0`) and additionally rejects values above `max[key]`. `getRentalSettings()` becomes `this.getNumbers('rental', DEFAULT_RENTAL_SETTINGS, { cancelFeeRate: 1, platformFeeRate: 1 })`. Add `cancelFeeRate: 0.2` to `DEFAULT_RENTAL_SETTINGS`. `order-timing.ts` exports the purchase constants with a comment pointing to UC12/UC13.

- [ ] **Step 4: Run** `npx vitest run tests/system-setting.test.ts` — Expected: PASS (5 tests).

- [ ] **Step 5: Commit** — `feat(settings): generic numeric settings reader and rental cancel fee rate`

---

### Task 2: Shared order-timer job replaces the rental scheduler

**Files:**
- Create: `src/jobs/due-timer-source.ts`, `src/jobs/order-timers.job.ts`
- Modify: `src/services/rental-timer.service.ts` (implement `DueTimerSource`, delete `startRentalScheduler`)
- Modify: `src/config/feature-env.ts` (add `jobs.orderTimers`), `src/config/env.ts` (remove `rentalSchedulerEnabled`), `src/server.ts`
- Modify: `.env.example`, `README.md` (replace `RENTAL_SCHEDULER_ENABLED=true` with the two new variables; note the alias; add a short "Adding an order timer source" note for UC12/UC13: implement `DueTimerSource`, append it in `server.ts`, read durations with `getNumbers(PURCHASE_TIMING_PREFIX, DEFAULT_PURCHASE_TIMINGS)`)
- Test: `tests/order-timers.test.ts` (new); `tests/rental-timer.test.ts` (remove the `startRentalScheduler` overlap test — overlap protection is now `startIntervalJob`'s, already covered on develop)

**Interfaces:**
- Consumes: `startIntervalJob(name, intervalMs, task, log?)` from `src/jobs/interval-job.ts`.
- Produces:
  - `interface DueTimerSource { name: string; runDue(now: Date): Promise<{ processed: number; failed: number }> }`
  - `type SourceRunResult = { processed: number; failed: number } | { error: string }`
  - `runDueSources(sources: readonly DueTimerSource[], now: Date, log?: Pick<Console, 'error'>): Promise<Record<string, SourceRunResult>>`
  - `startOrderTimersJob(sources: readonly DueTimerSource[]): { stop: () => void; runNow: () => Promise<void> } | undefined`
  - `RentalTimerService implements DueTimerSource`, `name = 'rental'`, `runDue(now: Date = this.clock.now())`
  - `featureEnv.jobs.orderTimers: { enabled: boolean; intervalMinutes: number }`

- [ ] **Step 1: Write the failing tests** in `tests/order-timers.test.ts` (no database)

```ts
it('runs every source with the same now and returns per-source results', async () => {
  const seen: Date[] = [];
  const a = { name: 'a', runDue: async (now: Date) => { seen.push(now); return { processed: 2, failed: 0 }; } };
  const b = { name: 'b', runDue: async (now: Date) => { seen.push(now); return { processed: 0, failed: 1 }; } };
  const now = new Date('2026-11-01T00:00:00Z');
  expect(await runDueSources([a, b], now)).toEqual({ a: { processed: 2, failed: 0 }, b: { processed: 0, failed: 1 } });
  expect(seen).toEqual([now, now]);
});

it('isolates a throwing source', async () => {
  const log = { error: vi.fn() };
  const bad = { name: 'bad', runDue: async () => { throw new Error('boom'); } };
  const good = { name: 'good', runDue: async () => ({ processed: 1, failed: 0 }) };
  const r = await runDueSources([bad, good], new Date(), log);
  expect(r.bad).toEqual({ error: 'boom' });
  expect(r.good).toEqual({ processed: 1, failed: 0 });
  expect(log.error).toHaveBeenCalledOnce();
});
```

Env tests: import `feature-env.ts` fresh per case with `vi.resetModules()` and `vi.stubEnv`:
- `NODE_ENV=development` → `enabled` true, `intervalMinutes` 1
- `ORDER_TIMERS_JOB_ENABLED=false` → false
- `RENTAL_SCHEDULER_ENABLED=false` → false
- `NODE_ENV=test` → false
- `ORDER_TIMERS_JOB_INTERVAL_MINUTES=0` → import throws (`positiveNumber` rule)

- [ ] **Step 2: Run** `npx vitest run tests/order-timers.test.ts` — Expected: FAIL (modules not found).

- [ ] **Step 3: Implement** `due-timer-source.ts` (sequential loop, catch per source, `error: err instanceof Error ? err.message : String(err)`), `order-timers.job.ts` (as in the spec, `runDueSources(sources, new Date())`), `featureEnv.jobs.orderTimers`. In `RentalTimerService`, add `public readonly name = 'rental'`, change `runDue` signature, delete `startRentalScheduler`. In `server.ts`, replace the `env.rentalSchedulerEnabled` block with `const orderTimersJob = startOrderTimersJob([container.rentalTimerService]);` after `createContainer()`, and `orderTimersJob?.stop()` in `shutdown` next to `donationExpiryJob?.stop()`.

- [ ] **Step 4: Run** `npx vitest run tests/order-timers.test.ts tests/rental-timer.test.ts && npm run typecheck && npm run lint` — Expected: all PASS, no type or lint errors (nothing references `startRentalScheduler` or `rentalSchedulerEnabled`).

- [ ] **Step 5: Commit** — `refactor(jobs): run rental timers through a shared order-timers job`

---

### Task 3: Shared cancel types and rental cancel policy

**Files:**
- Create: `src/types/order-cancel.types.ts`, `src/services/rental-cancel-policy.ts`
- Test: `tests/rental-cancel-policy.test.ts` (unit, no database)

**Interfaces:**
- Consumes: `RentalSettings.cancelFeeRate` (Task 1), `startOfRental(startDate: Date): Date` from `src/services/rental-time.ts`.
- Produces:
  - `type CancelActorRole = 'RENTER' | 'OWNER' | 'BUYER' | 'SELLER'`
  - `type CancelDecision = { allowed: true; fee: number; refund: number } | { allowed: false; code: string; message: string }`
  - `splitCancelRefund(total: number, fee: number): { fee: number; refund: number }` — fee clamped to `[0, total]`, `refund = total - fee`
  - `decideRentalCancel(order: { status: RentalOrderStatus; pricing: { rentalFee: number; totalPayable: number }; period: { startDate: Date } }, by: 'RENTER' | 'OWNER', now: Date, settings: Pick<RentalSettings, 'cancelFeeRate'>): CancelDecision`

- [ ] **Step 1: Write the failing tests** — one `it.each` over the spec table. Fixture: `pricing = { rentalFee: 150_000, totalPayable: 350_000 }`, `startDate = new Date('2026-11-05T00:00:00Z')`, `now = new Date('2026-11-01T03:00:00Z')`, `cancelFeeRate = 0.2`.

| status | by | expected |
|---|---|---|
| PENDING | RENTER | `{ allowed: true, fee: 0, refund: 0 }` |
| PENDING | OWNER | `allowed: false, code: 'RENTAL_CANCEL_USE_REJECT'` |
| ACCEPTED | RENTER / OWNER | `{ allowed: true, fee: 0, refund: 0 }` |
| PAID | RENTER | `{ allowed: true, fee: 30_000, refund: 320_000 }` |
| PAID | OWNER | `{ allowed: true, fee: 0, refund: 350_000 }` |
| SHIPPING, IN_USE, RETURNING, DISPUTING | both | `code: 'RENTAL_CANCEL_NOT_ALLOWED'` |
| COMPLETED, REJECTED, EXPIRED, CANCELLED | both | `code: 'INVALID_RENTAL_TRANSITION'` |

Extra cases:
- `PAID`/`RENTER` at `now = new Date('2026-11-04T17:00:00Z')` (= `startOfRental`) → fee 0, refund 350 000; at `2026-11-04T16:59:59.999Z` → fee 30 000.
- rounding: `rentalFee 50_001`, rate 0.2 → fee 10 000 (`Math.round(10_000.2)`).
- rate 0 → fee 0; rate 1 → fee 150 000, refund 200 000.
- `splitCancelRefund(100, 150)` → `{ fee: 100, refund: 0 }`; `splitCancelRefund(100, -5)` → `{ fee: 0, refund: 100 }`.

- [ ] **Step 2: Run** `npx vitest run tests/rental-cancel-policy.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** both files. Messages (Vietnamese): USE_REJECT → `'Chủ đồ chơi hãy dùng chức năng từ chối cho yêu cầu đang chờ.'`; NOT_ALLOWED → `'Đơn đã giao hàng, không thể hủy. Vui lòng mở khiếu nại nếu có vấn đề.'`; INVALID_RENTAL_TRANSITION → reuse the message from `rental-order-core.ts`. For unpaid statuses `refund` is 0 because nothing is in escrow.

- [ ] **Step 4: Run** `npx vitest run tests/rental-cancel-policy.test.ts` — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(rentals): rental cancel policy and shared cancel types`

---

### Task 4: `POST /rentals/:id/cancel` — service, ledger, record, API

**Files:**
- Modify: `src/models/rental-order.model.ts` (schema + `IRentalOrder`: `cancellation { by: enum ['RENTER','OWNER'], userId: ObjectId ref User, reason, fee, cancelledAt }`)
- Modify: `src/types/rental-order.types.ts` (`RentalOrderDto.cancellation?: { by; userId: string; reason; fee; cancelledAt: Date }`)
- Modify: `src/services/rental-order.mapper.ts` (map when `cancellation.cancelledAt` is set)
- Modify: `src/services/rental-order.service.ts` (`cancel`)
- Modify: `src/validations/rental-order.validation.ts` (`validateCancelRentalInput`), `src/controllers/rental-order.controller.ts` (`cancel` handler, same shape as `reject`), `src/routes/rental-order.routes.ts` (`router.post('/:id/cancel', authenticate, requireActor, controller.cancel)`)
- Modify: `docs/api/rentals.md` (new endpoint section: body, policy table, errors, example response)
- Test: `tests/rental-cancel.test.ts` (new, replica set)

**Interfaces:**
- Consumes: `decideRentalCancel`, `splitCancelRefund` (Task 3); `RentalSettings.cancelFeeRate` (Task 1); `loadForParty(actor, orderId, 'any')`, `transition(params)`, `notifyParty(order, to, title, body)`, `this.ledger.getOrCreateUserWallet(userId)`, `this.ledger.getOrCreateSystemWallet('escrow')`, `this.ledger.post(postingKey, reference, entries, session, description)`.
- Produces: `RentalOrderService.cancel(actor: RequestActor, orderId: string, reason: string): Promise<RentalOrderDto>`; `validateCancelRentalInput(body: unknown): { reason: string }` (trimmed, 5–500 chars, message `'Lý do hủy phải từ 5 đến 500 ký tự.'`).

- [ ] **Step 1: Write the failing tests** in `tests/rental-cancel.test.ts`. Setup mirrors `tests/rental-timer.test.ts` (`buildRentalApp(clock)`, owner, renter, toy, `toPaid()` helper = create 2026-11-05..07 → accept → `fund(renterId, 350_000)` → pay). `cancel(auth, id, reason = 'Đổi kế hoạch gia đình')` posts to `/api/v1/rentals/:id/cancel`.

- `renter cancels PENDING`: 200, `status 'CANCELLED'`, `cancellation.by 'RENTER'`, `fee 0`; no `WalletTransaction` with `reference.id = order`; a new create on the same dates returns 201.
- `renter cancels ACCEPTED` and `owner cancels ACCEPTED`: 200, `cancellation.by` matches, no ledger rows.
- `owner cancels PENDING`: 409 `RENTAL_CANCEL_USE_REJECT`, order still `PENDING`.
- `renter cancels PAID`: renter wallet 320 000, owner wallet 30 000, escrow 0; `sumBalances()` unchanged vs before cancel; `cancellation.fee 30_000`; one `OrderStatusHistory` row `PAID → CANCELLED` with `changedBy = renterId` and `notes` starting `'cancel:RENTER: '`.
- `renter cancels PAID after rental start`: `clock.set('2026-11-04T17:00:00Z')` → renter 350 000, owner wallet has no transaction for this order, `fee 0`.
- `owner cancels PAID`: renter 350 000, `cancellation.by 'OWNER'`, `fee 0`.
- `cannot cancel SHIPPING`: ship with two JPEG attachments (as in `rental-handover.test.ts`) → 409 `RENTAL_CANCEL_NOT_ALLOWED`.
- `cannot cancel a cancelled order` / `second cancel is rejected`: cancel PAID twice in sequence → 200 then 409 `INVALID_RENTAL_TRANSITION`; renter still 320 000.
- `parallel cancels on PAID`: renter and owner cancel via `Promise.all` → exactly one 200, one 409; exactly one cancel posting (`postingKey` `rental:<id>:cancel`).
- `cancel wins over an overdue PAYMENT timer`: order ACCEPTED, `clock.advanceHours(13)`, renter cancels → 200 `CANCELLED`; then `timerService.runDue()` → order still `CANCELLED`.
- `PAYMENT timer wins over a later cancel`: ACCEPTED, advance 13h, `runDue()` → `EXPIRED`; cancel → 409 `INVALID_RENTAL_TRANSITION`.
- `notifies both parties`: after renter cancels PAID, `notifier` captured one notification for owner and one for renter.
- `stranger gets 404`: third user → 404 `RENTAL_NOT_FOUND`.
- `rejects blank reason`: `{ reason: '    ' }` → 400 `VALIDATION_ERROR`; missing body → 400.

- [ ] **Step 2: Run** `npx vitest run tests/rental-cancel.test.ts` — Expected: FAIL (404 route not found).

- [ ] **Step 3: Implement model, DTO, mapper.**

- [ ] **Step 4: Implement `cancel`.** Order of operations from the spec "Service flow":
  1. `order = loadForParty(actor, orderId, 'any')`; `by = order.renterId.toString() === actor.userId ? 'RENTER' : 'OWNER'`.
  2. `decision = decideRentalCancel(order, by, now, await this.settings.getRentalSettings())`; not allowed → `throw new AppError(409, decision.code, decision.message)`.
  3. If `order.status === 'PAID'`, fetch renter, owner and escrow wallets **before** `transition` (see the comment in `pay`).
  4. `transition({ orderId, from: order.status, to: 'CANCELLED', changedBy: actor.userId, note: \`cancel:${by}: ${reason}\`, set: { cancellation: { by, userId, reason, fee: decision.fee, cancelledAt: now } }, inTransaction })` — `timer` is unset by `transition` automatically.
  5. `inTransaction` only for PAID: post `[escrow −totalPayable, renter +refund, owner +fee]` filtered for non-zero amounts, description `'Hoàn tiền hủy đơn thuê'`.
  6. Notify the other party and the actor. Copy: title `'Đơn thuê đã bị hủy'`; body names who cancelled (`'Người thuê'` / `'Chủ đồ chơi'`) and the reason, plus `Hoàn ${refund}đ, phí hủy ${fee}đ` when money moved (format numbers with `toLocaleString('vi-VN')`).

- [ ] **Step 5: Implement validation, controller handler, route, and the `docs/api/rentals.md` section.**

- [ ] **Step 6: Run** `npx vitest run tests/rental-cancel.test.ts` — Expected: PASS.

- [ ] **Step 7: Full verification** — `npm run typecheck && npm run lint && npx vitest run` — Expected: no type/lint errors; all test files pass (390 existing + new).

- [ ] **Step 8: Commit** — `feat(rentals): cancel rental orders with escrow refund (UC14)`
