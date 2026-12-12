# UC14 Cancel Order & Shared Order Scheduler — Backend Design

Date: 2026-10-28
Use cases: UC07, UC09, UC11, UC13, UC14 (timers); UC14 (cancellation)

## Goal

1. One shared job scheduler for every order deadline, with all durations read from `SystemSetting`.
2. User cancellation of rental orders under a status-based policy with escrow refunds.
3. Shared types and extension points so the purchase flow (UC12/UC13, built by another teammate) plugs its timers and cancel policy in without changing the scheduler.

## Current state

- Branch `feature/uc06-uc11-rental-flow-backend` (not merged into `develop`) already runs four rental timers through `RentalTimerService.runDue` and `startRentalScheduler` (`setInterval`, enabled by `RENTAL_SCHEDULER_ENABLED`): `OWNER_RESPONSE` 24h, `PAYMENT` 12h, `RECEIPT_CONFIRM` 48h, `SETTLEMENT` 72h, plus `RETURN_REMINDER` and `OVERDUE`. Durations come from `SystemSettingService.getRentalSettings()` (`rental.*` keys).
- `develop` has a second, separate scheduler: `jobs/interval-job.ts` (`startIntervalJob`), used by `jobs/donation-expiry.job.ts`, configured in `config/feature-env.ts`.
- Nothing produces `CANCELLED` for rental orders. `transition()` in `rental-order-core.ts` already gives one winner when a user action races a timer.
- `PurchaseOrder` exists only as a model (lowercase status, `timer.dueAt` without `kind`). No purchase service, route or ledger posting exists.
- `users.trust.score` exists but nothing computes it (UC25 is not built).

## Prerequisite

Merge `develop` into `feature/uc06-uc11-rental-flow-backend` (or merge the rental PR into `develop`) before this work. Six files conflict: `server/package-lock.json`, `server/src/container.ts`, `server/src/models/donation-request.model.ts`, `server/src/routes/index.ts`, `server/src/server.ts`, `server/vitest.config.ts`. The new branch `feature/uc14-cancel-order-scheduler` starts from the merged result.

## Scope

In scope:

- Shared scheduler (`DueTimerSource` registry on top of `startIntervalJob`), replacing `startRentalScheduler`.
- Generic numeric settings reader and declared purchase timing keys.
- Rental cancellation endpoint, policy, ledger posting and cancellation record.
- Shared cancel types for the purchase flow.

Out of scope:

- Purchase flow, purchase timers (Seller 24h response, Buyer 3-day auto-complete) and purchase cancellation. They will be implemented by the UC12/UC13 owner against the interfaces below.
- A ship deadline for `PAID` rental orders. A Renter whose Owner never ships cancels manually (fee waived once the rental start has passed, see policy).
- Changing `trust.score`. Cancellations are recorded as data only; UC25 counts them later.
- Migrating the donation expiry job to the registry. It keeps using `startIntervalJob` directly.

## Shared scheduler

### `jobs/due-timer-source.ts`

```ts
export interface DueTimerSource {
  name: string; // 'rental', later 'purchase'
  runDue(now: Date): Promise<{ processed: number; failed: number }>;
}

export const runDueSources = async (
  sources: readonly DueTimerSource[],
  now: Date,
  log?: Pick<Console, 'error'>,
): Promise<Record<string, { processed: number; failed: number } | { error: string }>>;
```

`runDueSources` runs the sources one after another. A source that throws is logged and recorded as `{ error }`; the remaining sources still run. Each source handles its own per-order failures (log, count as failed, retry next tick), as `RentalTimerService.runDue` does today.

### Rental source

`RentalTimerService` implements `DueTimerSource` (`name = 'rental'`). Its signature becomes `runDue(now: Date = this.clock.now())`, so existing tests that call `runDue()` with a fake clock keep working. Its switch over timer kinds is unchanged. `startRentalScheduler` is deleted.

### `jobs/order-timers.job.ts`

```ts
export const startOrderTimersJob = (sources: readonly DueTimerSource[]) => {
  if (!featureEnv.jobs.orderTimers.enabled) return undefined;
  return startIntervalJob(
    'order-timers',
    featureEnv.jobs.orderTimers.intervalMinutes * 60_000,
    () => runDueSources(sources, new Date()),
  );
};
```

`featureEnv.jobs.orderTimers`:

- `enabled`: `NODE_ENV !== 'test'` and `ORDER_TIMERS_JOB_ENABLED !== 'false'`. For compatibility, `RENTAL_SCHEDULER_ENABLED=false` also disables it. `env.rentalSchedulerEnabled` is removed.
- `intervalMinutes`: `ORDER_TIMERS_JOB_INTERVAL_MINUTES`, default 1.

`server.ts` builds the source list from the container (`[container.rentalTimerService]`) and stops the job on shutdown. The purchase flow appends its source to this list.

### Timing settings

`SystemSettingService` gains:

```ts
getNumbers<T extends Record<string, number>>(
  prefix: string,
  defaults: T,
  max?: Partial<Record<keyof T, number>>,
): Promise<T>;
```

It reads keys `<prefix>.<name>` and keeps the default for a missing, non-numeric, negative or above-`max` value. `getRentalSettings()` becomes `getNumbers('rental', DEFAULT_RENTAL_SETTINGS)`.

`constants/order-timing.ts` declares the purchase defaults for the UC12/UC13 owner:

| Key | Default | Meaning |
|---|---|---|
| `purchase.sellerResponseHours` | 24 | `PAID` → auto-cancel with full refund (UC12) |
| `purchase.buyerAutoCompleteHours` | 72 | `SHIPPING` → auto-complete (UC13, "3 days") |

All durations are in hours. Settings are read on every action that sets a deadline, so a changed value applies to deadlines set after the change; deadlines already stored on orders are not recomputed.

Timer-to-use-case map after this work:

| Use case | Order | Timer | Default | Status |
|---|---|---|---|---|
| UC07 | rental | `OWNER_RESPONSE` | 24h | exists |
| UC08 | rental | `PAYMENT` | 12h | exists |
| UC09 | rental | `RECEIPT_CONFIRM` | 48h | exists |
| UC11 | rental | `SETTLEMENT` | 72h | exists |
| UC12 | purchase | Seller response | 24h | purchase owner |
| UC13 | purchase | Buyer auto-complete | 72h | purchase owner |

## Rental cancellation

### Policy

Pure function in `services/rental-cancel-policy.ts`:

```ts
decideRentalCancel(
  order: Pick<RentalOrderDoc, 'status' | 'pricing' | 'period'>,
  by: CancelActorRole, // 'RENTER' | 'OWNER'
  now: Date,
  settings: Pick<RentalSettings, 'cancelFeeRate'>,
): CancelDecision;
```

| Status | Renter | Owner |
|---|---|---|
| `PENDING` | allowed, no money | rejected with `409 RENTAL_CANCEL_USE_REJECT` (the Owner uses reject) |
| `ACCEPTED` | allowed, no money | allowed, no money |
| `PAID` | allowed, fee = `round(cancelFeeRate × pricing.rentalFee)`; fee = 0 when `now >= startOfRental(period.startDate)` (Owner has not shipped by the start) | allowed, fee = 0 (100% refund) |
| `SHIPPING`, `IN_USE`, `RETURNING`, `DISPUTING` | `409 RENTAL_CANCEL_NOT_ALLOWED`, message points to a dispute | same |
| `COMPLETED`, `REJECTED`, `EXPIRED`, `CANCELLED` | `409 INVALID_RENTAL_TRANSITION` | same |

The start instant is `startOfRental(period.startDate)` from `rental-time.ts`.

New setting `rental.cancelFeeRate`, default `0.2`, added to `RentalSettings` and `DEFAULT_RENTAL_SETTINGS`. Valid range 0–1; a stored value above 1 falls back to the default.

### Shared types (`types/order-cancel.types.ts`)

```ts
export type CancelActorRole = 'RENTER' | 'OWNER' | 'BUYER' | 'SELLER';

export type CancelDecision =
  | { allowed: true; fee: number; refund: number }
  | { allowed: false; code: string; message: string };

// total = amount held in escrow; refund = total - fee
export const splitCancelRefund = (total: number, fee: number): { fee: number; refund: number };
```

`splitCancelRefund` clamps `fee` to `[0, total]`. The purchase flow writes `decidePurchaseCancel` with the same return type: Buyer cancelling at `PAID` pays a fee, Seller cancelling refunds 100%, `SHIPPING` and later are blocked.

### Endpoint

`POST /rentals/:id/cancel`, `authenticate` + `requireActor`. Body `{ reason: string }`, trimmed, 5–500 characters (`validateCancelRentalInput` in `rental-order.validation.ts`, same style as `validateRejectRentalInput`; documented in `server/docs/api/rentals.md`, rental routes have no OpenAPI file). The actor must be the order's Renter or Owner, otherwise the existing party check returns 404. Response: `RentalOrderDto`.

### Service flow (`RentalOrderService.cancel`)

1. `loadForParty(actor, orderId)` and derive `by` from the actor.
2. Read settings, call `decideRentalCancel`. Not allowed → throw `AppError(409, code)`.
3. For a `PAID` order, create the renter, owner and escrow wallets before the transaction (same reason as `pay`).
4. `transition({ from: order.status, to: 'CANCELLED', changedBy: actor.userId, note: 'cancel:<by>: <reason>', unset timer, set cancellation, inTransaction })`. The `from` filter guarantees one winner against timers and the other party's actions; a lost race returns `409 INVALID_RENTAL_TRANSITION`.
5. `inTransaction`, only when the order was `PAID`: post with `postingKey = rental:<id>:cancel`:
   - escrow `−pricing.totalPayable` (`rentalFee + depositAmount`; the platform fee is only taken from the Owner share at settlement)
   - renter `+(totalPayable − fee)`
   - owner `+fee` (omitted when fee = 0)
   The unique `entryKey` keeps a retried request from posting twice.
6. Notify both parties with who cancelled, the reason, and, if money moved, the refund and fee amounts.

Releasing the calendar needs no code: `CANCELLED` is terminal, and terminal orders no longer hold dates. Rental listings are never locked, so there is nothing to reopen.

### Data

`RentalOrder` gains:

```ts
cancellation?: {
  by: 'RENTER' | 'OWNER';
  userId: ObjectId;
  reason: string;
  fee: number;
  cancelledAt: Date;
};
```

It is mapped into `RentalOrderDto`. `OrderStatusHistory.changedBy` is the cancelling user. UC25 can count cancellations per user from either source. No index is added now.

## Errors

| Code | HTTP | When |
|---|---|---|
| `RENTAL_CANCEL_USE_REJECT` | 409 | Owner cancels a `PENDING` order |
| `RENTAL_CANCEL_NOT_ALLOWED` | 409 | `SHIPPING` or later, non-terminal |
| `INVALID_RENTAL_TRANSITION` | 409 | terminal status, or lost a race |
| `VALIDATION_ERROR` | 400 | missing or invalid reason |
| `NOT_FOUND` | 404 | not a party, or unknown order |

## Testing

Existing rental tests (replica set helper, fixtures, fake `Clock`) must still pass.

- `rental-cancel-policy.test.ts` (unit): every cell of the policy table; fee rounding; fee waived exactly at the rental start instant; `cancelFeeRate` 0 and 1.
- `order-timers.test.ts` (unit): `runDueSources` runs every source, isolates a throwing source, returns per-source results; `featureEnv.jobs.orderTimers` honours `ORDER_TIMERS_JOB_ENABLED` and the `RENTAL_SCHEDULER_ENABLED=false` alias.
- `system-setting.test.ts`: `getNumbers` defaults, overrides, invalid values; `cancelFeeRate` above 1 falls back.
- `rental-cancel.test.ts` (integration, replica set):
  - Renter cancels `PENDING` / `ACCEPTED`: `CANCELLED`, no ledger rows, dates bookable again.
  - Owner cancels `ACCEPTED`; Owner cancels `PENDING` → 409 `RENTAL_CANCEL_USE_REJECT`.
  - Renter cancels `PAID`: renter, owner and escrow balances match the formula; ledger posting sums to 0.
  - Renter cancels `PAID` after the rental start: full refund.
  - Owner cancels `PAID`: full refund, no owner entry.
  - `SHIPPING` → 409 `RENTAL_CANCEL_NOT_ALLOWED`; `COMPLETED` → 409 `INVALID_RENTAL_TRANSITION`.
  - Cancel racing the `PAYMENT` timer: exactly one of `CANCELLED` / `EXPIRED`.
  - Two parallel cancels of a `PAID` order: one succeeds, one 409, one posting.
  - Stranger → 404; empty reason → 400.

## Files

New:

- `server/src/jobs/due-timer-source.ts`, `server/src/jobs/order-timers.job.ts`
- `server/src/constants/order-timing.ts`
- `server/src/types/order-cancel.types.ts`
- `server/src/services/rental-cancel-policy.ts`
- tests listed above

Changed:

- `server/src/config/feature-env.ts`, `server/src/config/env.ts` (drop `rentalSchedulerEnabled`), `server/.env.example`, `server/README.md`
- `server/src/server.ts` (start `startOrderTimersJob`, remove `startRentalScheduler`)
- `server/src/services/rental-timer.service.ts`, `server/src/services/system-setting.service.ts`
- `server/src/types/rental-order.types.ts` (`cancelFeeRate`, `cancellation` in DTO)
- `server/src/models/rental-order.model.ts`, `server/src/services/rental-order.mapper.ts`
- `server/src/services/rental-order.service.ts` (`cancel`)
- `server/src/validations/rental-order.validation.ts`, `server/src/controllers/rental-order.controller.ts`, `server/src/routes/rental-order.routes.ts`
- `server/docs/api/rentals.md`

## Implementation order

1. Prerequisite merge and new branch.
2. `getNumbers` and `cancelFeeRate` setting.
3. `DueTimerSource`, `runDueSources`, `order-timers.job`, `featureEnv`, `server.ts`; remove `startRentalScheduler`.
4. Shared cancel types and `decideRentalCancel` (unit tests first).
5. Model, DTO, service `cancel`, ledger posting (integration tests first).
6. Validation, controller, route, OpenAPI and API docs.
7. Purchase timing constants and README notes for the UC12/UC13 owner.
