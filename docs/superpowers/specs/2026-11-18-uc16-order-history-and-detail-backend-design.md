# UC16: Rental Order History and Detail Backend Design

## Goal

Provide a robust backend API for UC16 (Order History & Order Details):
1. **Order List by Role & Status Filter**: Enable users to view rental orders filtered by their role (`renter` vs `owner`) and order status (or status group), populated with toy and counterparty summaries in a single batch query without N+1 query bottlenecks.
2. **Comprehensive Order Detail**: Return complete order data including current/final status, toy summary, participant profiles, chronological timeline history (`OrderStatusHistory`), and role-tailored financial breakdown (`financialBreakdown` / bảng chia tiền).

---

## Current Repository Context

- **Routing & Mount Path** (`server/src/app.ts`, `server/src/routes/index.ts`):
  - Base route prefix is `/api/v1/rentals`.
  - `GET /api/v1/rentals` maps to `controller.list`.
  - `GET /api/v1/rentals/:id` maps to `controller.get`.
  - `GET /api/v1/rentals/:id/history` maps to `controller.history`.
- **Authorization & Data Isolation** (`server/src/services/rental-order.service.ts`):
  - `loadForParty(actor, orderId, role)` enforces that the caller must be a participant (`renterId` or `ownerId`), throwing `404 RENTAL_NOT_FOUND` to strangers to preserve order privacy.
  - For UC16, `loadForParty` is extended to permit `actor.role === 'admin'`.
- **Data Models**:
  - `RentalOrder`: contains `code`, `renterId`, `ownerId`, `toyId`, `period`, `pricing`, `status`, `timer`, `handover`, `returnInfo`, `settlement`.
  - `OrderStatusHistory`: contains `orderType`, `orderId`, `oldStatus`, `newStatus`, `changedBy`, `notes`, `occurredAt`.
  - `Toy`: contains `name`, `images`, `priceOrRate`, `depositPrice`, `slug`, `status`.
  - `User`: contains `fullName`, `avatar`, `trust.score`, `verificationStatus`.
- **Financial & Settlement Logic** (`server/src/services/rental-pricing.ts`):
  - Initial payment: `rentalFee = days × dailyRate`, `depositAmount = toy.depositPrice`, `totalPayable = rentalFee + depositAmount`.
  - On settlement (result `GOOD`):
    - Escrow deducts: `-(rentalFee + depositAmount)`.
    - Owner receives: `rentalFee - platformFee + lateFee`.
    - Platform receives: `platformFee`.
    - Renter receives refund: `depositAmount - lateFee`.
  - On `DISPUTING`: funds remain frozen in escrow until dispute resolution.

---

## Scope

### Included
1. **Order List API Enhancements (`GET /api/v1/rentals`)**:
   - Query validation supporting `role: 'renter' | 'owner'` (defaults to `'renter'`; `role: 'all'` allowed exclusively for admins).
   - Query parameter `status` supporting:
     - Single status (e.g. `PENDING`, `IN_USE`, `COMPLETED`).
     - Comma-separated list of statuses (e.g. `PENDING,ACCEPTED`).
   - Query parameter `group` supporting status groups: `all`, `pending`, `active`, `completed`, `cancelled`, `disputed`.
   - Batch population of `toy` (`id`, `name`, `slug`, `primaryImage`, `dailyRate`, `depositAmount`) and `counterpart` user (`id`, `fullName`, `avatar`, `trustScore`, `verified`, `role`).
2. **Order Detail API Enhancements (`GET /api/v1/rentals/:id`)**:
   - Full order detail payload accessible by renter, owner, or admin.
   - Populated `toy` and both `renter` and `owner` profile summaries.
   - Embedded `timeline`: array of chronological milestones from `OrderStatusHistory`, enriched with actor display details (`name`, `role`, `isSystem`).
   - Embedded `financialBreakdown` (Bảng chia tiền):
     - Tailored strictly to the calling actor's role.
     - **For Renter**: `rentalFee`, `depositPaid`, `lateFee`, `depositRefunded`, `totalActualCost`, `settlementStatus`.
     - **For Owner**: `grossRentalFee`, `platformFee`, `lateCompensation`, `netEarnings`, `payoutStatus`.
     - **For Admin**: complete view containing both renter and owner metrics, static escrow balance calculation, and platform earnings.
3. **Dedicated Status History API (`GET /api/v1/rentals/:id/history`)**:
   - Maintained for backward compatibility: keeps `changedBy: string` while adding optional `actor` display object.

### Excluded (Non-goals & Anti-goals)
- Frontend UI components or views (this specification covers backend APIs and data models only).
- Creating or executing state transitions (handled by UC06–UC11).
- Modifying wallet transactions or creating top-ups/withdrawals.
- **Anti-goal**: Leaking internal platform fee deduction or owner net earnings to the renter.
- **Anti-goal**: Causing N+1 queries in the order list endpoint.

---

## Builder Decisions & Clarifications (Design Calls)

1. **API Endpoints Base Path**:
   - Routes are mounted at `/api/v1/rentals`, aligning with `app.ts` and existing route conventions.
2. **Admin Access & Data Scope**:
   - On `GET /api/v1/rentals/:id`: Admins are permitted to view full details of any order.
   - On `GET /api/v1/rentals`: Admins can pass `role=all` to list all orders across the platform. Non-admin users must specify `role=renter` or `role=owner` (default `renter`) and only see their own orders.
   - In `financialBreakdown` for admins: Escrow status is calculated statically from `pricing.totalPayable` and order state without adding runtime dependency on the ledger/wallet service.
3. **Query Parameter Precedence (`status` vs `group`)**:
   - If `status` is explicitly provided, it takes precedence.
   - If only `group` is provided, it maps to its corresponding status list:
     - `pending`: `['PENDING']`
     - `active`: `['ACCEPTED', 'PAID', 'SHIPPING', 'IN_USE', 'RETURNING']`
     - `completed`: `['COMPLETED']`
     - `cancelled`: `['CANCELLED', 'REJECTED', 'EXPIRED']`
     - `disputed`: `['DISPUTING']`
     - `all`: all statuses.
   - If both `status` and `group` are provided, `status` values must belong to the specified group; otherwise `400 VALIDATION_ERROR` is returned.
4. **Timeline System Actor**:
   - When `changedBy` equals `SYSTEM_ACTOR_ID` (`000000000000000000000001`), timeline actor resolves to:
     `{ id: null, name: 'Hệ thống', role: 'system', isSystem: true }`.
   - `GET /api/v1/rentals/:id/history` preserves `changedBy: string` for 100% backward compatibility with existing tests.
5. **Financial Breakdown in Exceptional States (`DISPUTING`, In-flight)**:
   - When order is `DISPUTING`:
     - Renter: `settlementStatus: 'DISPUTED'`, `depositRefunded: 0`, `isEstimated: true`, description indicates deposit is temporarily frozen pending dispute resolution.
     - Owner: `payoutStatus: 'DISPUTED'`, `netEarnings: 0`, `isEstimated: true`.
   - In-flight (`PAID`, `SHIPPING`, `IN_USE`, `RETURNING`):
     - Renter: `settlementStatus: 'HELD_IN_ESCROW'`, `totalActualCost: rentalFee + lateFee`.
     - Owner: `payoutStatus: 'ESCROW_HELD'`.

---

## Detailed API Specifications

### 1. `GET /api/v1/rentals`

#### Query Parameters
- `role`: `'renter' | 'owner'` (or `'all'` for admins only, default `'renter'`)
- `status`: string (optional, e.g. `'COMPLETED'` or `'IN_USE,RETURNING'`)
- `group`: `'all' | 'pending' | 'active' | 'completed' | 'cancelled' | 'disputed'` (optional)
- `page`: integer $\ge 1$ (default 1)
- `limit`: integer $1..50$ (default 10)

#### Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "673998b3c8f8b80012345678",
        "code": "RO261118A1B2C3",
        "role": "renter",
        "status": "IN_USE",
        "period": {
          "startDate": "2026-11-20",
          "endDate": "2026-11-25"
        },
        "pricing": {
          "days": 6,
          "dailyRate": 50000,
          "rentalFee": 300000,
          "depositAmount": 500000,
          "totalPayable": 800000
        },
        "toy": {
          "id": "673998b3c8f8b80012345679",
          "name": "Bộ xếp hình Lego Technic 42115",
          "slug": "bo-xep-hinh-lego-technic-42115",
          "primaryImage": "https://res.cloudinary.com/.../toy1.jpg",
          "dailyRate": 50000,
          "depositAmount": 500000
        },
        "counterpart": {
          "id": "673998b3c8f8b80012345680",
          "fullName": "Nguyễn Văn A",
          "avatar": "https://res.cloudinary.com/.../avatar.jpg",
          "trustScore": 95,
          "verified": true,
          "role": "owner"
        },
        "timer": {
          "kind": "RETURN_REMINDER",
          "dueAt": "2026-11-25T17:00:00.000Z"
        },
        "createdAt": "2026-11-18T08:00:00.000Z",
        "updatedAt": "2026-11-18T09:30:00.000Z"
      }
    ],
    "total": 42,
    "page": 1,
    "limit": 10
  }
}
```

---

### 2. `GET /api/v1/rentals/:id`

#### Authorization
- Authenticated user must be either `renterId`, `ownerId`, or have role `admin`.
- Non-participant non-admins receive `404 RENTAL_NOT_FOUND` to preserve order privacy.

#### Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "id": "673998b3c8f8b80012345678",
    "code": "RO261118A1B2C3",
    "status": "COMPLETED",
    "period": {
      "startDate": "2026-11-10",
      "endDate": "2026-11-15"
    },
    "pricing": {
      "days": 6,
      "dailyRate": 50000,
      "rentalFee": 300000,
      "depositAmount": 500000,
      "platformFeeRate": 0.1,
      "platformFee": 30000,
      "totalPayable": 800000
    },
    "toy": {
      "id": "673998b3c8f8b80012345679",
      "name": "Bộ xếp hình Lego Technic 42115",
      "slug": "bo-xep-hinh-lego-technic-42115",
      "images": [
        { "url": "https://res.cloudinary.com/.../toy1.jpg", "publicId": "toy1" }
      ],
      "dailyRate": 50000,
      "depositAmount": 500000
    },
    "renter": {
      "id": "673998b3c8f8b80012345681",
      "fullName": "Trần Thị B",
      "avatar": "https://res.cloudinary.com/.../renter.jpg",
      "trustScore": 88,
      "verified": true
    },
    "owner": {
      "id": "673998b3c8f8b80012345680",
      "fullName": "Nguyễn Văn A",
      "avatar": "https://res.cloudinary.com/.../owner.jpg",
      "trustScore": 95,
      "verified": true
    },
    "handover": {
      "ownerPhotos": [],
      "shippedAt": "2026-11-10T02:00:00.000Z",
      "renterPhotos": [],
      "receivedAt": "2026-11-10T08:00:00.000Z",
      "autoConfirmed": false
    },
    "rentalStartedAt": "2026-11-10T08:00:00.000Z",
    "returnInfo": {
      "photos": [],
      "note": "Đồ chơi còn nguyên vẹn, trả đúng hạn",
      "requestedAt": "2026-11-16T01:00:00.000Z",
      "lateDays": 1,
      "lateFee": 50000
    },
    "settlement": {
      "result": "GOOD",
      "settledAt": "2026-11-16T09:00:00.000Z",
      "autoSettled": false
    },
    "timeline": [
      {
        "oldStatus": null,
        "newStatus": "PENDING",
        "changedBy": {
          "id": "673998b3c8f8b80012345681",
          "name": "Trần Thị B",
          "role": "renter",
          "isSystem": false
        },
        "notes": "Tạo yêu cầu thuê",
        "occurredAt": "2026-11-08T10:00:00.000Z"
      },
      {
        "oldStatus": "PENDING",
        "newStatus": "ACCEPTED",
        "changedBy": {
          "id": "673998b3c8f8b80012345680",
          "name": "Nguyễn Văn A",
          "role": "owner",
          "isSystem": false
        },
        "notes": "Chủ đồ chơi chấp nhận yêu cầu thuê",
        "occurredAt": "2026-11-08T14:30:00.000Z"
      },
      {
        "oldStatus": "RETURNING",
        "newStatus": "COMPLETED",
        "changedBy": {
          "id": "673998b3c8f8b80012345680",
          "name": "Nguyễn Văn A",
          "role": "owner",
          "isSystem": false
        },
        "notes": "Quyết toán đơn thuê hoàn tất",
        "occurredAt": "2026-11-16T09:00:00.000Z"
      }
    ],
    "financialBreakdown": {
      "role": "renter",
      "currency": "VND",
      "isEstimated": false,
      "settlementStatus": "SETTLED",
      "items": {
        "rentalFee": 300000,
        "depositPaid": 500000,
        "lateFee": 50000,
        "depositRefunded": 450000,
        "totalActualCost": 350000
      },
      "summary": {
        "status": "SETTLED",
        "description": "Đơn thuê đã quyết toán xong. Bạn đã thanh toán 350,000 VND và nhận lại 450,000 VND tiền cọc."
      }
    },
    "createdAt": "2026-11-08T10:00:00.000Z",
    "updatedAt": "2026-11-16T09:00:00.000Z"
  }
}
```

---

## Financial Breakdown Logic (Bảng chia tiền)

The breakdown is generated dynamically based on the order status and caller identity:

### 1. Renter View (`role === 'renter'`)
- `isEstimated`: `true` if `status !== 'COMPLETED' && status !== 'CANCELLED' && status !== 'REJECTED' && status !== 'EXPIRED'`.
- Status mapping (`settlementStatus`):
  - `PENDING`, `ACCEPTED`: `'PENDING_PAYMENT'`
  - `PAID`, `SHIPPING`, `IN_USE`, `RETURNING`: `'HELD_IN_ESCROW'`
  - `COMPLETED`: `'SETTLED'`
  - `CANCELLED`, `REJECTED`, `EXPIRED`: `'REFUNDED'` (or `'CANCELLED'` if never paid)
  - `DISPUTING`: `'DISPUTED'`
- Formula:
  - `rentalFee`: `order.pricing.rentalFee`
  - `depositPaid`: is order paid (`PAID` through `COMPLETED`, `DISPUTING`, `RETURNING`) ? `order.pricing.depositAmount` : `0`
  - `lateFee`: `order.returnInfo?.lateFee ?? 0`
  - `depositRefunded`:
    - In `COMPLETED`: `Math.max(0, depositPaid - lateFee)`
    - In `CANCELLED` / `REJECTED` / `EXPIRED`: full refund of all amounts paid
    - In `DISPUTING`: `0` (temporarily held in escrow)
    - In-flight (`PAID` to `RETURNING`): estimated as `Math.max(0, depositPaid - lateFee)`
  - `totalActualCost`:
    - In `COMPLETED`: `rentalFee + lateFee`
    - In-flight: `rentalFee + lateFee`
    - In `CANCELLED` / `REJECTED` / `EXPIRED`: `0`

### 2. Owner View (`role === 'owner'`)
- `isEstimated`: `true` if order is not terminal (`status !== 'COMPLETED' && status !== 'CANCELLED' && status !== 'REJECTED' && status !== 'EXPIRED'`).
- Status mapping (`payoutStatus`):
  - `PENDING`, `ACCEPTED`: `'WAITING_PAYMENT'`
  - `PAID`, `SHIPPING`, `IN_USE`, `RETURNING`: `'ESCROW_HELD'`
  - `COMPLETED`: `'PAID_OUT'`
  - `CANCELLED`, `REJECTED`, `EXPIRED`: `'CANCELLED'`
  - `DISPUTING`: `'DISPUTED'`
- Formula:
  - `grossRentalFee`: `order.pricing.rentalFee`
  - `platformFeeRate`: `order.pricing.platformFeeRate`
  - `platformFee`: `order.pricing.platformFee`
  - `lateCompensation`: `order.returnInfo?.lateFee ?? 0`
  - `netEarnings`:
    - In `COMPLETED`: `grossRentalFee - platformFee + lateCompensation`
    - In `CANCELLED` / `REJECTED` / `EXPIRED`: `0`
    - In `DISPUTING`: `0` (held in escrow)
    - In-flight: estimated as `grossRentalFee - platformFee + lateCompensation`.

### 3. Admin View (`actor.role === 'admin'`)
- Returns combined breakdowns along with platform earnings (`platformFee`) and static escrow status.

---

## Performance & Query Design

- In `RentalOrderRepository.listForParty`:
  - Fetch page items: `this.model.find(filter).sort(...).skip(...).limit(...)`.
  - Batch collect all `toyId`s, `renterId`s, and `ownerId`s from the fetched page items.
  - Query toys: `Toy.find({ _id: { $in: toyIds } }).select('name slug images priceOrRate depositPrice')`.
  - Query users: `User.find({ _id: { $in: userIds } }).select('fullName avatar trust verificationStatus')`.
  - In-memory mapping to build the enriched response in $O(N)$ with no N+1 database queries.
- In `RentalOrderService.get`:
  - Fetch order by ID and verify party authorization (permitting renter, owner, or admin).
  - Query toy and counterpart user in parallel via `Promise.all`.
  - Query `OrderStatusHistory` sorted by `occurredAt: 1`. Batch resolve actor names/avatars; map system actor ID to system display object.
  - Compute financial breakdown via pure helper function `computeFinancialBreakdown(order, actorRole)`.

---

## Verification & Testing Plan

1. **Unit Tests**:
   - `rental-financial-breakdown.test.ts`: test financial breakdown calculation for renter, owner, and admin across multiple states (`PENDING`, `PAID`, `IN_USE`, `RETURNING` with late days, `COMPLETED`, `DISPUTING`, `CANCELLED`).
   - `rental-order.mapper.test.ts`: test mapping of enriched order list and detail items.
2. **Integration / API Tests**:
   - `rental-order-history-api.test.ts`:
     - Test `GET /api/v1/rentals` as renter with tab `renter`.
     - Test `GET /api/v1/rentals` as owner with tab `owner`.
     - Test filtering by status (`IN_USE`) and by status group (`active`, `completed`).
     - Test pagination.
     - Test `GET /api/v1/rentals/:id` as renter: assert embedded toy, timeline, and renter financial breakdown.
     - Test `GET /api/v1/rentals/:id` as owner: assert owner financial breakdown (contains net earnings and platform fee).
     - Test `GET /api/v1/rentals/:id` as admin: assert full visibility.
     - Test `GET /api/v1/rentals/:id` as stranger: assert `404 RENTAL_NOT_FOUND` (privacy preservation).
     - Test backward compatibility of `GET /api/v1/rentals/:id/history`.
