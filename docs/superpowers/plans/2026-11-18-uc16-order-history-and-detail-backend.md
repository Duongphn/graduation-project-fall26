# UC16: Rental Order History and Detail Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the backend APIs for UC16: rental order history listing by role and status with batch-populated toy/counterpart metadata, and order detail with chronological status timeline and role-tailored financial breakdown.

**Architecture:** Extended MVC with Express controllers, services, and repository layers in Node.js/TypeScript. Batch enrichment of MongoDB references in the repository/service layer prevents N+1 queries. Domain logic for financial breakdowns is isolated in pure helper functions with comprehensive unit tests.

**Tech Stack:** Node.js, Express, TypeScript, Mongoose/MongoDB, Vitest, Supertest, Zod.

**Spec:** [docs/superpowers/specs/2026-11-18-uc16-order-history-and-detail-backend-design.md](file:///C:/graduation-project-fall26/docs/superpowers/specs/2026-11-18-uc16-order-history-and-detail-backend-design.md)

---

## Global Constraints

- Base API route prefix must be `/api/v1/rentals`.
- Business time zone is `Asia/Ho_Chi_Minh` (fixed UTC+7).
- Stranger access to order details (`GET /api/v1/rentals/:id`) must return `404 RENTAL_NOT_FOUND` to preserve order privacy.
- Existing endpoint `GET /api/v1/rentals/:id/history` must remain backward compatible (`changedBy: string`).
- Internal platform fee deductions and owner net earnings must never be leaked to the renter.
- Database queries for list endpoints must use batch `$in` lookups; no N+1 queries.

---

## Review Focus

1. **Non-admin requesting `role=all`**: Non-admin calling `GET /api/v1/rentals?role=all` must be rejected with `403 FORBIDDEN` or `400 VALIDATION_ERROR`.
2. **Conflicting `group` and `status` filters**: Calling `GET /api/v1/rentals?group=pending&status=COMPLETED` must return `400 VALIDATION_ERROR`.
3. **Timeline System Actor handling**: Milestones created by `SYSTEM_ACTOR_ID` (`000000000000000000000001`) must render as `{ id: null, name: 'Hệ thống', role: 'system', isSystem: true }` without database lookup failures.
4. **Disputed order financial breakdown**: Orders in `DISPUTING` state must show `depositRefunded: 0`, `settlementStatus: 'DISPUTED'`, and explanation notice that funds are frozen.
5. **In-flight late fee calculation**: Orders in `RETURNING` state with late days must correctly reflect the penalty in `lateFee` and deduct from estimated refund before settlement.

---

## Task Decomposition

### Task 1: DTO Interfaces & Types Definition

**Files:**
- Modify: `server/src/types/rental-order.types.ts`
- Test: `server/tests/unit/rental-types.test.ts`

**Interfaces:**
- Consumes: `RentalOrderStatus`, `RentalTimerKind` from `server/src/constants/rental-order-status.ts`.
- Produces:
  - `RentalStatusGroup`: `'all' | 'pending' | 'active' | 'completed' | 'cancelled' | 'disputed'`
  - `RentalToySummaryDto`: `{ id: string; name: string; slug: string; primaryImage?: string; dailyRate: number; depositAmount: number }`
  - `RentalCounterpartDto`: `{ id: string; fullName: string; avatar?: string; trustScore?: number; verified: boolean; role: 'renter' | 'owner' }`
  - `RentalTimelineEntryDto`: `{ oldStatus?: RentalOrderStatus; newStatus: RentalOrderStatus; changedBy: { id: string | null; name: string; role: string; isSystem: boolean }; notes?: string; occurredAt: Date }`
  - `RentalFinancialBreakdownDto`: Role-specific breakdown interface for `renter`, `owner`, and `admin`.
  - `RentalOrderItemDto`: Enriched order summary item for list endpoint.
  - `RentalOrderDetailDto`: Extended detail interface with `timeline`, `financialBreakdown`, `toy`, `renter`, and `owner`.
  - `RentalListQuery`: Updated query interface accepting `role?: 'renter' | 'owner' | 'all'`, `status?: RentalOrderStatus | RentalOrderStatus[]`, `group?: RentalStatusGroup`.

- [ ] **Step 1: Write the failing type test**

Create `server/tests/unit/rental-types.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type {
  RentalFinancialBreakdownDto,
  RentalOrderItemDto,
  RentalTimelineEntryDto,
} from '../../src/types/rental-order.types.js';

describe('UC16 Rental Types & DTO contracts', () => {
  it('defines valid shapes for timeline, financial breakdown, and list items', () => {
    const timelineEntry: RentalTimelineEntryDto = {
      newStatus: 'PENDING',
      changedBy: { id: null, name: 'Hệ thống', role: 'system', isSystem: true },
      occurredAt: new Date(),
    };
    expect(timelineEntry.changedBy.isSystem).toBe(true);

    const breakdown: RentalFinancialBreakdownDto = {
      role: 'renter',
      currency: 'VND',
      isEstimated: false,
      settlementStatus: 'SETTLED',
      items: {
        rentalFee: 300000,
        depositPaid: 500000,
        lateFee: 0,
        depositRefunded: 500000,
        totalActualCost: 300000,
      },
      summary: {
        status: 'SETTLED',
        description: 'Đơn thuê đã quyết toán hoàn tất.',
      },
    };
    expect(breakdown.role).toBe('renter');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix server test -- tests/unit/rental-types.test.ts`
Expected: FAIL due to missing type definitions.

- [ ] **Step 3: Implement types in `server/src/types/rental-order.types.ts`**

Export the required DTO types, `RentalStatusGroup`, and status group mapping constant `STATUS_GROUP_MAP`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix server test -- tests/unit/rental-types.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/types/rental-order.types.ts server/tests/unit/rental-types.test.ts
git commit -m "feat(rentals): define UC16 types and DTO interfaces"
```

---

### Task 2: Pure Domain Financial Breakdown Computation

**Files:**
- Create: `server/src/services/rental-financial-breakdown.ts`
- Test: `server/tests/unit/rental-financial-breakdown.test.ts`

**Interfaces:**
- Consumes: `RentalOrderDoc | IRentalOrder`, `RentalFinancialBreakdownDto` from `rental-order.types.ts`.
- Produces:
  - `computeFinancialBreakdown(order: IRentalOrder, role: 'renter' | 'owner' | 'admin'): RentalFinancialBreakdownDto`

- [ ] **Step 1: Write failing unit tests for financial breakdown across states**

Create `server/tests/unit/rental-financial-breakdown.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { computeFinancialBreakdown } from '../../src/services/rental-financial-breakdown.js';
import type { IRentalOrder } from '../../src/models/rental-order.model.js';
import { Types } from 'mongoose';

const baseOrder: IRentalOrder = {
  _id: new Types.ObjectId(),
  code: 'RO261118A1B2C3',
  renterId: new Types.ObjectId(),
  ownerId: new Types.ObjectId(),
  toyId: new Types.ObjectId(),
  period: { startDate: new Date('2026-11-20'), endDate: new Date('2026-11-25') },
  pricing: {
    days: 6,
    dailyRate: 50000,
    rentalFee: 300000,
    depositAmount: 500000,
    platformFeeRate: 0.1,
    platformFee: 30000,
    totalPayable: 800000,
  },
  status: 'COMPLETED',
  settlement: { result: 'GOOD', settledAt: new Date('2026-11-26') },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('computeFinancialBreakdown', () => {
  it('computes correct settlement breakdown for renter when completed', () => {
    const res = computeFinancialBreakdown(baseOrder, 'renter');
    expect(res.role).toBe('renter');
    expect(res.isEstimated).toBe(false);
    expect(res.settlementStatus).toBe('SETTLED');
    expect(res.items.depositRefunded).toBe(500000);
    expect(res.items.totalActualCost).toBe(300000);
  });

  it('computes owner earnings with platform fee deduction when completed', () => {
    const res = computeFinancialBreakdown(baseOrder, 'owner');
    expect(res.role).toBe('owner');
    expect(res.payoutStatus).toBe('PAID_OUT');
    expect(res.items.grossRentalFee).toBe(300000);
    expect(res.items.platformFee).toBe(30000);
    expect(res.items.netEarnings).toBe(270000);
  });

  it('handles DISPUTING order with frozen deposit and 0 refund', () => {
    const disputedOrder: IRentalOrder = {
      ...baseOrder,
      status: 'DISPUTING',
      settlement: undefined,
    };
    const renterRes = computeFinancialBreakdown(disputedOrder, 'renter');
    expect(renterRes.settlementStatus).toBe('DISPUTED');
    expect(renterRes.isEstimated).toBe(true);
    expect(renterRes.items.depositRefunded).toBe(0);

    const ownerRes = computeFinancialBreakdown(disputedOrder, 'owner');
    expect(ownerRes.payoutStatus).toBe('DISPUTED');
    expect(ownerRes.items.netEarnings).toBe(0);
  });

  it('handles RETURNING order with late fee deduction', () => {
    const lateOrder: IRentalOrder = {
      ...baseOrder,
      status: 'RETURNING',
      returnInfo: {
        requestedAt: new Date(),
        lateDays: 2,
        lateFee: 100000,
        photos: [],
      },
    };
    const renterRes = computeFinancialBreakdown(lateOrder, 'renter');
    expect(renterRes.items.lateFee).toBe(100000);
    expect(renterRes.items.depositRefunded).toBe(400000);
    expect(renterRes.items.totalActualCost).toBe(400000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix server test -- tests/unit/rental-financial-breakdown.test.ts`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `computeFinancialBreakdown` in `server/src/services/rental-financial-breakdown.ts`**

Implement calculation rules per spec:
- Renter items: `rentalFee`, `depositPaid`, `lateFee`, `depositRefunded`, `totalActualCost`, `settlementStatus`, and localized `summary.description`.
- Owner items: `grossRentalFee`, `platformFee`, `lateCompensation`, `netEarnings`, `payoutStatus`, and localized `summary.description`.
- Admin view: nested renter and owner views + platform revenue.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix server test -- tests/unit/rental-financial-breakdown.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/rental-financial-breakdown.ts server/tests/unit/rental-financial-breakdown.test.ts
git commit -m "feat(rentals): implement pure financial breakdown calculations"
```

---

### Task 3: Query Validation for Role, Status, and Groups

**Files:**
- Modify: `server/src/validations/rental-order.validation.ts`
- Test: `server/tests/unit/rental-order.validation.test.ts`

**Interfaces:**
- Consumes: `RentalListQuery`, `STATUS_GROUP_MAP` from `rental-order.types.ts`.
- Produces:
  - `validateRentalListQuery(query: unknown, actorRole?: string): RentalListQuery`

- [ ] **Step 1: Write failing unit test for list query validation**

Create `server/tests/unit/rental-order.validation.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { validateRentalListQuery } from '../../src/validations/rental-order.validation.js';

describe('validateRentalListQuery', () => {
  it('defaults role to renter and page/limit correctly', () => {
    const res = validateRentalListQuery({});
    expect(res.role).toBe('renter');
    expect(res.page).toBe(1);
    expect(res.limit).toBe(10);
  });

  it('allows role=all only if caller is admin', () => {
    expect(() => validateRentalListQuery({ role: 'all' }, 'user')).toThrow();
    const adminRes = validateRentalListQuery({ role: 'all' }, 'admin');
    expect(adminRes.role).toBe('all');
  });

  it('resolves group=active into status array', () => {
    const res = validateRentalListQuery({ group: 'active' });
    expect(res.status).toEqual(['ACCEPTED', 'PAID', 'SHIPPING', 'IN_USE', 'RETURNING']);
  });

  it('rejects conflicting group and status', () => {
    expect(() => validateRentalListQuery({ group: 'pending', status: 'COMPLETED' })).toThrow();
  });

  it('parses comma-separated status strings', () => {
    const res = validateRentalListQuery({ status: 'PENDING,ACCEPTED' });
    expect(res.status).toEqual(['PENDING', 'ACCEPTED']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix server test -- tests/unit/rental-order.validation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `validateRentalListQuery` in `server/src/validations/rental-order.validation.ts`**

Update validation logic using Zod and query normalizer:
- Role check: accept `'renter' | 'owner'`, or `'all'` if `actorRole === 'admin'`.
- Status & group resolution: map comma-separated values to array of `RentalOrderStatus`, expand `group` via `STATUS_GROUP_MAP`, and check intersection if both provided.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix server test -- tests/unit/rental-order.validation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/validations/rental-order.validation.ts server/tests/unit/rental-order.validation.test.ts
git commit -m "feat(rentals): enhance query validation with status groups and admin role"
```

---

### Task 4: Repository Batch-Enrichment for Order History

**Files:**
- Modify: `server/src/repositories/rental-order.repository.ts`
- Test: `server/tests/rental-order-repository.test.ts`

**Interfaces:**
- Consumes: `RentalOrderDoc`, `Toy`, `User`, `RentalOrderItemDto`.
- Produces:
  - `listForParty(userId: string, role: 'renter' | 'owner' | 'all', statusFilter: RentalOrderStatus[] | undefined, page: number, limit: number): Promise<{ items: RentalOrderItemDto[]; total: number }>`

- [ ] **Step 1: Write test exercising multi-status, role=all, and batch populated metadata**

Update `server/tests/rental-order-repository.test.ts` to assert that items returned from `listForParty`:
- Include `toy` summary (`name`, `slug`, `primaryImage`, `dailyRate`).
- Include `counterpart` summary (`fullName`, `avatar`, `role`).
- Support querying array of statuses `$in: ['PENDING', 'ACCEPTED']`.
- Support `role === 'all'` querying all records without filtering `userId`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix server test -- tests/rental-order-repository.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement batch enrichment in `RentalOrderRepository.listForParty`**

In `server/src/repositories/rental-order.repository.ts`:
- Build filter:
  - If `role === 'renter'`: `{ renterId: new Types.ObjectId(userId) }`.
  - If `role === 'owner'`: `{ ownerId: new Types.ObjectId(userId) }`.
  - If `role === 'all'`: `{}`.
  - If `statusFilter`: `{ status: { $in: statusFilter } }`.
- Fetch `items` with `.skip().limit()`.
- Collect unique `toyIds` and `counterpartUserIds` (renterId if owner, ownerId if renter).
- Run `Promise.all([ Toy.find(...), User.find(...) ])`.
- Map documents into `RentalOrderItemDto` in memory.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix server test -- tests/rental-order-repository.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/repositories/rental-order.repository.ts server/tests/rental-order-repository.test.ts
git commit -m "feat(rentals): batch enrich order list with toy and counterpart metadata"
```

---

### Task 5: Service & Controller Integration for Order Detail & History

**Files:**
- Modify: `server/src/services/rental-order.service.ts`
- Modify: `server/src/services/rental-order.mapper.ts`
- Modify: `server/src/controllers/rental-order.controller.ts`

**Interfaces:**
- Consumes: `computeFinancialBreakdown`, `RentalOrderRepository.listForParty`.
- Produces:
  - `RentalOrderService.get(actor: RequestActor, orderId: string): Promise<RentalOrderDetailDto>`
  - `RentalOrderService.list(actor: RequestActor, query: RentalListQuery): Promise<{ items: RentalOrderItemDto[]; total: number; page: number; limit: number }>`
  - `RentalOrderService.history(actor: RequestActor, orderId: string): Promise<RentalHistoryEntryDto[]>`

- [ ] **Step 1: Update `loadForParty` authorization**

In `server/src/services/rental-order.service.ts`:
Allow `actor.role === 'admin'` to pass `loadForParty(actor, orderId, 'any')` even if not renter or owner.

- [ ] **Step 2: Update `RentalOrderService.get` to populate full detail**

1. Fetch order using `this.loadForParty(actor, orderId, 'any')`.
2. Fetch `Toy`, `Renter User`, and `Owner User` in parallel.
3. Fetch `OrderStatusHistory` rows sorted by `{ occurredAt: 1 }`.
4. Batch resolve user names for history actors; map `SYSTEM_ACTOR_ID` to `{ id: null, name: 'Hệ thống', role: 'system', isSystem: true }`.
5. Call `computeFinancialBreakdown(order, effectiveRole)` where `effectiveRole` is `'admin'` if `actor.role === 'admin'`, `'renter'` if caller is renter, else `'owner'`.
6. Return `RentalOrderDetailDto` with embedded `toy`, `renter`, `owner`, `timeline`, and `financialBreakdown`.

- [ ] **Step 3: Update `RentalOrderController.list`**

Pass `req.auth?.role` into `validateRentalListQuery(req.query, req.auth?.role)` so admin can pass `role=all`.

- [ ] **Step 4: Run existing rental test suite to verify no regressions**

Run: `npm --prefix server test -- tests/rental-review.test.ts tests/rental-settle.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/services/rental-order.service.ts server/src/services/rental-order.mapper.ts server/src/controllers/rental-order.controller.ts
git commit -m "feat(rentals): enrich order detail with timeline, financial breakdown, and admin support"
```

---

### Task 6: End-to-End API Integration Tests (UC16)

**Files:**
- Create: `server/tests/rental-order-history-api.test.ts`

**Interfaces:**
- Tests all endpoints via HTTP requests:
  - `GET /api/v1/rentals`
  - `GET /api/v1/rentals/:id`
  - `GET /api/v1/rentals/:id/history`

- [ ] **Step 1: Write integration tests covering all UC16 requirements and Review Focus cases**

Create `server/tests/rental-order-history-api.test.ts` testing:
1. List rentals as renter: filters tab `renter`, includes toy and owner counterpart info.
2. List rentals with status group `group=active` vs `group=completed`.
3. List rentals as admin with `role=all` sees all orders.
4. Non-admin attempting `role=all` gets 400/403.
5. Get rental detail as renter: contains `timeline`, `toy`, `renter`, `owner`, and renter `financialBreakdown`.
6. Get rental detail as owner: contains owner `financialBreakdown` with platform fee and net earnings.
7. Get rental detail as stranger: returns `404 RENTAL_NOT_FOUND`.
8. Order with system transition (e.g. timeout) has timeline entry with `isSystem: true`.
9. Backward compatibility: `GET /api/v1/rentals/:id/history` returns array with `changedBy: string`.

- [ ] **Step 2: Run new integration test to verify it passes**

Run: `npm --prefix server test -- tests/rental-order-history-api.test.ts`
Expected: PASS.

- [ ] **Step 3: Run full server test suite to ensure zero regressions**

Run: `npm --prefix server test`
Expected: All tests PASS.

- [ ] **Step 4: Commit**

```bash
git add server/tests/rental-order-history-api.test.ts
git commit -m "test(rentals): add comprehensive integration tests for UC16 order history and detail"
```

---

## Plan Self-Review Checklist

- [x] **Spec coverage**: Covers `GET /api/v1/rentals` (tabs, status/group filters, batch toy/counterpart metadata), `GET /api/v1/rentals/:id` (detail, timeline, role-specific financial breakdown), admin access, and `/history` backward compatibility.
- [x] **Step scan**: Each step contains exact signatures, paths, tests, commands, and commit messages.
- [x] **Type consistency**: DTO interface names and properties match across Tasks 1–6.
- [x] **Review Focus**: All 5 potential failure modes are explicitly covered and tested in Task 2, Task 3, and Task 6.
- [x] **Proportion**: Focused and concise without redundant implementation transcript.
