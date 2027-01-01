# Rentals Feature Module (UC06–UC11, UC14, UC17–UC19)

The `rentals` module provides APIs for the complete peer-to-peer toy rental workflow: quote and order creation, Owner review, wallet payment into escrow, handover with condition photos, return request with late fee calculation, condition settlement (GOOD or DAMAGED), and order cancellation with escrow refunds.

All routes are mounted under `/api/v1/rentals`. Every endpoint requires authentication (`request.auth`).

---

## Endpoints Overview

| Method | Path | Use Case | Actor | Description |
|---|---|---|---|---|
| `POST` | `/quote` | UC06 | Renter | Calculates price quote for a number of days and checks the toy has no active order, without booking |
| `POST` | `/` | UC06 | Renter | Creates a rental request (`PENDING`) for a number of days; the toy then has an active order (no dates are held, the period starts at receipt) |
| `GET` | `/` | UC07 | Renter / Owner | Lists rental orders filtered by role (`renter` or `owner`) and optional status |
| `GET` | `/:id` | UC07 | Party | Retrieves order details (includes Renter trust details if actor is Owner) |
| `GET` | `/:id/history` | UC07 | Party | Retrieves chronological order status transition history |
| `POST` | `/:id/accept` | UC07 | Owner | Accepts a pending rental request (`ACCEPTED`), starts 12h payment timer |
| `POST` | `/:id/reject` | UC07 | Owner | Rejects a pending request (`REJECTED`) with a required reason, frees calendar |
| `POST` | `/:id/cancel` | UC14 | Party | Cancels the order under the status policy (`CANCELLED`), refunds escrow for `PAID` orders, frees the toy |
| `GET` | `/:id/vouchers` | UC09 | Renter | Vouchers the renter can pick on an `ACCEPTED` order, with the discount for this order |
| `POST` | `/:id/voucher-preview` | UC09 | Renter | Previews the price after a voucher code on an `ACCEPTED` order; does not use up a voucher use |
| `POST` | `/:id/pay` | UC08, UC09 | Renter | Debits Renter wallet into escrow (`PAID`), optionally with a voucher code |
| `POST` | `/:id/ship` | UC09 | Owner | Uploads handover photos and ships toy (`SHIPPING`), starts 48h receipt timer |
| `POST` | `/:id/receive` | UC09 | Renter | Uploads receipt photos, starts the rental (`IN_USE`) and records the rental period from the receipt day |
| `POST` | `/:id/return` | UC10 | Renter | Uploads return photos, computes late fee (`RETURNING`), starts 72h settlement timer |
| `POST` | `/:id/damage-assessment` | UC12 | Owner/Admin | Uses Gemini to compare delivery and return photos; low confidence or any AI failure returns only manual-review guidance |
| `POST` | `/:id/settle` | UC11 | Owner | Settles as `GOOD` (distributes escrow) or `DAMAGED` (opens Dispute, holds escrow) |
| `POST` | `/:id/complaints` | UC17 | Renter | Reports a problem within 24h of receipt (`IN_USE` → `DISPUTING`), opens a Dispute, holds escrow |
| `GET` | `/:id/dispute` | UC17–19 | Party | The order's dispute as the parties see it: claim, evidence, deadline, reply |
| `POST` | `/:id/dispute/response` | UC18 | Respondent | Answers the dispute once within 72h; the Admin may rule right after |

---

## Detailed Endpoint Specifications

### 1. Quote Rental Request (UC06)
- **Method / Path**: `POST /api/v1/rentals/quote`
- **Auth**: User token
- **Request Body**:
  ```json
  {
    "toyId": "64b000000000000000000001",
    "days": 3
  }
  ```
  `days` is an integer from `MIN_RENTAL_DAYS` (2) to `rental.maxDays` (default 30). A string (`"3"`), a fraction (`2.5`), `1`, `31` or a missing value is `400 VALIDATION_ERROR`. The renter picks no dates: the period is recorded when the toy is received (see Confirm Receipt).
- **Response (`200 OK`)**:
  ```json
  {
    "success": true,
    "data": {
      "available": true,
      "pricing": {
        "days": 3,
        "dailyRate": 50000,
        "rentalFee": 150000,
        "depositAmount": 200000,
        "platformFeeRate": 0.1,
        "platformFee": 15000,
        "totalPayable": 350000
      }
    }
  }
  ```
  `available` is `false` while the toy has a non-terminal rental order (each toy has at most one active order).

### 2. Create Rental Request (UC06)
- **Method / Path**: `POST /api/v1/rentals`
- **Auth**: Verified User (trust score >= 30, cannot rent own listing)
- **Request Body**:
  ```json
  {
    "toyId": "64b000000000000000000001",
    "days": 3
  }
  ```
  `days` follows the same rule as the quote. If the toy already has a non-terminal order (or two renters submit at the same time and one loses), the response is `409 TOY_CURRENTLY_RENTED`, "Đồ chơi đang được thuê, vui lòng quay lại sau."
- **Response (`201 Created`)**:
  ```json
  {
    "success": true,
    "data": {
      "id": "6adfe1bb48bae8ee26e82ce4",
      "code": "RO261101ABCDEF",
      "toyId": "64b000000000000000000001",
      "renterId": "...",
      "ownerId": "...",
      "pricing": {
        "days": 3,
        "dailyRate": 50000,
        "rentalFee": 150000,
        "depositAmount": 200000,
        "platformFeeRate": 0.1,
        "platformFee": 15000,
        "totalPayable": 350000
      },
      "status": "PENDING",
      "timer": {
        "kind": "OWNER_RESPONSE",
        "dueAt": "2026-11-02T03:00:00.000Z"
      },
      "createdAt": "2026-11-01T03:00:00.000Z",
      "updatedAt": "2026-11-01T03:00:00.000Z"
    }
  }
  ```

  The order DTO has no `period` until the toy is received (`period?` is optional; see Confirm Receipt). Orders created before this change keep the `period` they were created with.

### 3. List Rental Orders (UC07)
- **Method / Path**: `GET /api/v1/rentals`
- **Query Parameters**:
  - `role` (`'renter' | 'owner'`, required): Filter by party role.
  - `status` (`RentalOrderStatus`, optional): Filter by order status.
  - `page` (number >= 1, default: 1)
  - `limit` (number 1..100, default: 20)
- **Response (`200 OK`)**:
  ```json
  {
    "success": true,
    "data": {
      "items": [ /* RentalOrderDto */ ],
      "total": 1,
      "page": 1,
      "limit": 20
    }
  }
  ```

### 4. Get Rental Order Detail (UC07)
- **Method / Path**: `GET /api/v1/rentals/:id`
- **Response (`200 OK`)**:
  Returns `RentalOrderDetailDto`. When requested by the Owner, `renter` information (`fullName`, `avatar`, `trustScore`, `verified`) is included.
  - `delivery { recipientName, phone, province, ward, street }`: where the Renter receives the toy, copied from the default address when the request is created. Sent to the Renter from `PENDING` to `DISPUTING`, to the Owner from `ACCEPTED` to `DISPUTING`, to an Admin only while `DISPUTING`; never after the order has ended and never in lists.
  - `complaintDueAt`: end of the Renter's complaint period, once the toy is received.

### 4a. Change the Delivery Address (UC07)
- **Method / Path**: `PATCH /api/v1/rentals/:id/delivery`
- **Auth**: Renter only, while the order is `PENDING`, `ACCEPTED` or `PAID` (before the handover)
- **Body**: `{ "addressId": "<id in the Renter's own address book>" }`
- **Response (`200 OK`)**: the updated order. After acceptance the Owner is notified (without the address in the text).

### 5. Get Order Status History (UC07)
- **Method / Path**: `GET /api/v1/rentals/:id/history`
- **Response (`200 OK`)**:
  ```json
  {
    "success": true,
    "data": [
      {
        "oldStatus": "PENDING",
        "newStatus": "ACCEPTED",
        "changedBy": "...",
        "occurredAt": "2026-11-01T03:10:00.000Z"
      }
    ]
  }
  ```

### 6. Accept Rental Request (UC07)
- **Method / Path**: `POST /api/v1/rentals/:id/accept`
- **Auth**: Owner only
- **Response (`200 OK`)**: Updates status to `ACCEPTED` and sets `timer { kind: 'PAYMENT', dueAt }`, where `dueAt = now + rental.paymentHours`. Legacy orders that already have a `period` keep the old cap: `min(now + paymentHours, end of start day)`. Accepting after the 24h response deadline returns `409 INVALID_RENTAL_TRANSITION`, even if the scheduler has not expired the request yet. The Owner response deadline is `now + rental.ownerResponseHours` with no end-of-day cap.

### 7. Reject Rental Request (UC07)
- **Method / Path**: `POST /api/v1/rentals/:id/reject`
- **Auth**: Owner only
- **Request Body**:
  ```json
  {
    "reason": "Đồ chơi đang được bảo dưỡng định kỳ."
  }
  ```
- **Response (`200 OK`)**: Updates status to `REJECTED`, unsets timer, and frees the toy for new requests.

### 8. Cancel Rental Order (UC14)
- **Method / Path**: `POST /api/v1/rentals/:id/cancel`
- **Auth**: Party only (Renter or Owner)
- **Request Body**:
  ```json
  {
    "reason": "Đổi kế hoạch gia đình"
  }
  ```
  `reason`: string, required, trimmed, 5–500 characters.
- **Cancellation Policy**:
  | Status | Renter | Owner |
  |---|---|---|
  | `PENDING` | Allowed, no escrow movement | `409 RENTAL_CANCEL_USE_REJECT` (Owner must use reject) |
  | `ACCEPTED` | Allowed, no escrow movement | Allowed, no escrow movement |
  | `PAID` | Allowed: cancel fee = `round(cancelFeeRate * rentalFee)` (default 20%), refund = `totalPayable - fee`. Fee waived (0 fee, 100% refund) if `now >= shipDueAt` (new orders: Owner has not shipped within `rental.shipHours` after payment). Legacy orders (a `period` set at creation) have no `shipDueAt` and use `now >= startOfRental(startDate)` | Allowed: 0 fee, 100% refund (`totalPayable` returned to Renter) |
  | `SHIPPING`, `IN_USE`, `RETURNING`, `DISPUTING` | `409 RENTAL_CANCEL_NOT_ALLOWED` | `409 RENTAL_CANCEL_NOT_ALLOWED` |
  | `COMPLETED`, `REJECTED`, `EXPIRED`, `CANCELLED` | `409 INVALID_RENTAL_TRANSITION` | `409 INVALID_RENTAL_TRANSITION` |

- **Response (`200 OK`)**:
  ```json
  {
    "success": true,
    "data": {
      "id": "64b000000000000000000002",
      "code": "RNT-123456",
      "status": "CANCELLED",
      "cancellation": {
        "by": "RENTER",
        "userId": "64b000000000000000000010",
        "reason": "Đổi kế hoạch gia đình",
        "fee": 30000,
        "cancelledAt": "2026-11-01T03:00:00.000Z"
      }
    }
  }
  ```

### 9. Pay Rental Order into Escrow (UC08)
- **Method / Path**: `POST /api/v1/rentals/:id/pay`
- **Auth**: Renter only
- **Response (`200 OK`)**: Updates status to `PAID`, posts double-entry transaction debiting Renter `totalPayable` and crediting `escrow`, and, for new orders (no `period` yet), sets `shipDueAt = now + rental.shipHours` (default 48h; the value is captured into the order's policy like the other deadlines, GB-38). The Owner must ship before `shipDueAt`; after it the Renter can cancel for free.
- **Body (optional)**: `{ "voucherCode": "GIAM20" }` — case-insensitive.
- **Voucher rules (UC09)**:
  - Only the rental fee is discounted; the deposit is never reduced. The discount is capped at the rental fee (`maxDiscount` also caps percentage vouchers).
  - Vouchers are issued by Admins (see [vouchers.md](vouchers.md)) and work on any owner's rental listing. The voucher must be `active`, inside `validFrom`–`validTo`, and the rental fee before discount must reach `minOrderValue`.
  - The new pricing, the voucher use and the escrow posting happen in one transaction: an `INSUFFICIENT_BALANCE` or a voucher that just ran out changes nothing.
  - The last use turns the voucher `used_up`; later attempts get `409 VOUCHER_USED_UP` ("Used Up"). Two renters racing for the last use: exactly one succeeds.
  - **The platform (Admin) bears the discount V.** `pricing.rentalFee` and `pricing.platformFee` keep the original price; `pricing.totalPayable = rentalFee − V + depositAmount` is what the renter pays and what escrow holds; `pricing.voucher` holds `{ voucherId, code, discountAmount }`.
  - Settlement GOOD: `escrow −(R+D−V)`, `owner +(R−F+L)` (same as without a voucher), `platform +(F−V)`, `renter +(D−L)`. Dispute ruling: frozen `R+D−V`, platform `F'−V`, owner and renter as without a voucher; the rent refund G is capped at the rent actually paid (`R−V`). The platform wallet may go negative when V > F (the only non-external wallet allowed to).
  - Cancelling a `PAID` order refunds what the renter paid (minus the cancel fee, computed on the original rental fee) and gives the voucher use back in the same transaction (`used_up` → `active`; a voucher an Admin disabled stays `disabled`).
  - Vouchers do not apply to purchase orders: `POST /purchase-orders/buy-now` with `voucherCode` is `400 VALIDATION_ERROR`.

### 9a. Pick a Voucher (UC09)
- **Method / Path**: `GET /api/v1/rentals/:id/vouchers`
- **Who**: the renter, while the order is `ACCEPTED`.
- **Response (`200 OK`)**: up to 20 vouchers that are `active`, inside their validity period and not used up: `{ code, discountType, discountValue, maxDiscount?, minOrderValue, remaining, validTo, usable, discountAmount, reason? }`. `discountAmount` is computed on this order's rental fee. A voucher whose `minOrderValue` the order does not reach is listed with `usable: false`, `discountAmount: 0` and the reason. Usable vouchers come first, biggest discount first. Picking one goes through the preview below, then `pay`.

### 9b. Preview a Voucher (UC09)
- **Method / Path**: `POST /api/v1/rentals/:id/voucher-preview`
- **Auth**: Renter only; order must be `ACCEPTED`
- **Body**: `{ "voucherCode": "GIAM20" }`
- **Response (`200 OK`)**: `{ code, rentalFee, discountAmount, rentalFeeAfterDiscount, depositAmount, totalPayable }`. Same checks and errors as paying with a voucher; nothing is saved.

### 10. Ship Handover with Photos (UC09)
- **Method / Path**: `POST /api/v1/rentals/:id/ship`
- **Auth**: Owner only
- **Content-Type**: `multipart/form-data`
- **Form Data**:
  - `photos`: 1–10 image files (JPEG, PNG, WebP; max 5MB each).
  - `complete` (`"true" | "false"`, optional on the API, required in the web client): the handover check of GB-41, "Complete as described" or "Something is missing". Left out, nothing is recorded (older clients).
  - `missingNote` (string): required when `complete` is `"false"`, 3–300 characters after trim, what is missing (GB-42). It is added to the notification of the other party.
  - `method` (`"DELIVERY" | "LOCAL_PICKUP"`, optional): how the toy is handed over. `carrierName` (max 100) and `trackingCode` (max 50) are optional and kept only for `DELIVERY`. Stored in `handover`.
- **Response (`200 OK`)**: Updates status to `SHIPPING`, sets `handover.ownerPhotos`, `handover.ownerCheck { complete, missingNote? }` when sent and `timer { kind: 'RECEIPT_CONFIRM', dueAt: now + 48h }`.

### 11. Confirm Receipt (UC09)
- **Method / Path**: `POST /api/v1/rentals/:id/receive`
- **Auth**: Renter only
- **Content-Type**: `multipart/form-data`
- **Form Data**:
  - `photos`: 1–10 image files (receipt condition).
  - `complete` (`"true" | "false"`, optional on the API, required in the web client): the handover check of GB-41, "Complete as described" or "Something is missing". Left out, nothing is recorded (older clients).
  - `missingNote` (string): required when `complete` is `"false"`, 3–300 characters after trim, what is missing (GB-42). It is added to the notification of the other party.
- **Response (`200 OK`)**: Updates status to `IN_USE`, sets `rentalStartedAt: now`, writes `period` for orders without one (`startDate` = receipt day in Vietnam time, so a receipt at 23:30 VN is that VN day, not the UTC day; `endDate = startDate + days − 1`; orders that already have a legacy `period` keep it). The receipt auto-confirm (after `receiptAutoConfirmHours`) writes the period the same way and records `handover.renterCheck { complete: true }` (GB-41: the automatic confirmation counts as "Complete as described"; older auto-confirmed orders without it are returned with the same value). The settlement auto-settle likewise records `settlement.check { complete: true }`. Also sets `handover.renterCheck` when sent, and sets `timer { kind: 'RETURN_REMINDER', dueAt: rentalEnd - 24h }`.

### 12. Request Return with Late Fee (UC10)
- **Method / Path**: `POST /api/v1/rentals/:id/return`
- **Auth**: Renter only
- **Content-Type**: `multipart/form-data`
- **Form Data**:
  - `photos`: 1–10 image files.
  - `note` (string, optional): Notes up to 500 characters.
  - `complete` (`"true" | "false"`, optional on the API, required in the web client): the handover check of GB-41, "Complete as described" or "Something is missing". Left out, nothing is recorded (older clients).
  - `missingNote` (string): required when `complete` is `"false"`, 3–300 characters after trim, what is missing (GB-42). It is added to the notification of the other party.
- **Response (`200 OK`)**: Computes `lateDays` and `lateFee` (capped at deposit), stores `returnInfo.check` when sent, updates status to `RETURNING`, sets `timer { kind: 'SETTLEMENT', dueAt: now + 72h }`.

### 12a. AI Damage Assessment (UC12)
- **Method / Path**: `POST /api/v1/rentals/:id/damage-assessment`
- **Auth**: Owner or Admin; the order must be `RETURNING`.
- **Input**: No request body. The server loads the stored handover and return photos from the configured Cloudinary account and sends them to Gemini as multimodal input.
- **Safe fallback**: If confidence is below `0.80`, the images are not comparable, the toy cannot be matched, evidence is insufficient, the feature is disabled, or any download/Gemini/validation error occurs, the response data is exactly:
  ```json
  { "status": "NEEDS_MANUAL_REVIEW", "message": "cần kiểm tra bằng mắt", "cached": false }
  ```
- **Completed suggestion**: At confidence `>= 0.80`, returns `assessment` (`NO_VISIBLE_DAMAGE` or `POSSIBLE_DAMAGE`), `confidence`, a neutral Vietnamese `summary`, structured `findings`, and a disclaimer. This endpoint never settles the order, changes the Owner's choice, attributes fault, or calculates compensation.
- Results are cached/audited by order, image public IDs, model, and prompt version. Gemini credentials remain server-side.

### 13. Settle Rental (UC11)
- **Method / Path**: `POST /api/v1/rentals/:id/settle`
- **Auth**: Owner only
- **Content-Type**: `application/json` or `multipart/form-data`
- **Input Parameters**:
  - `result`: `'GOOD'` or `'DAMAGED'`.
  - For `GOOD`: Escrow is distributed (`escrow -(R+D)`, `owner +(R-F+L)`, `platform +F`, `renter +(D-L)`). Order moves to `COMPLETED`.
  - For `DAMAGED`: Requires `description` (10–1000 characters) and 1–10 evidence `photos`. Creates an open `Dispute` record, holds escrow untouched, and order moves to `DISPUTING`. Rejected with `409 INVALID_RENTAL_TRANSITION` once the 72h settlement deadline has passed (the order is then auto-settled as GOOD). `GOOD` is still accepted after the deadline.
  - `complete` (`"true" | "false"` or a JSON boolean, optional on the API, required in the web client): the Owner's handover check of GB-41 when the toy comes back. `"false"` needs `missingNote` (3–300 characters) and `missingParts` (repeat the field once per part, 1–10 parts of up to 60 characters, like the Renter complaint), and is only accepted with `DAMAGED` (`400 VALIDATION_ERROR` with `details.field = 'complete'` for `GOOD`: a missing part opens the dispute path, GB-42). Stored as `settlement.check { complete, missingNote?, missingParts? }`; the parts are also copied to the dispute's `missingParts`.
  - GB-42: a part named in `missingParts` that an earlier handover of the order already reported missing (the note or parts of `handover.ownerCheck`, `handover.renterCheck` or `returnInfo.check` answered `complete: false`; compared without accents, case or punctuation, as whole words in order) is refused with `400 PART_ALREADY_REPORTED_MISSING`, `details { field: 'missingParts', part, step }`, before any upload. A part the earlier notes do not mention, or an earlier "Complete as described", opens the dispute as usual.
- **Response (`200 OK`)**: Updates order to `COMPLETED` or `DISPUTING`. A `DAMAGED` report sets the dispute's reply deadline (`timer.dueAt`, `rental.disputeReplyHours`, default 72h) and notifies the Admins with a link to `/admin/disputes/:disputeId`.

### 14. Renter Complaint (UC17)
- **Method / Path**: `POST /api/v1/rentals/:id/complaints` (`multipart/form-data`), the Renter only (`403` for the Owner).
- **Form Data**: `reason` (`DAMAGED_ON_RECEIPT | MISSING_PARTS | NOT_AS_DESCRIBED | OTHER`), `description` (10–1000 characters after trim), `photos` (1–10 images), and for `MISSING_PARTS` only: `missingParts` (repeat the field once per part; 1–10 parts, each up to 60 characters after trim; blank and duplicate lines, ignoring case, are dropped). Other reasons ignore `missingParts`. GB-42: a part the Owner already reported missing when sending (`handover.ownerCheck` with `complete: false`, matched like the settle check) is refused with `400 PART_ALREADY_REPORTED_MISSING`.
- **When**: order `IN_USE`, at most `rental.renterComplaintHours` (default 24, copied onto the order like the other time limits, GB-38) after `rentalStartedAt`; later is `409 COMPLAINT_WINDOW_CLOSED`.
- **Response (`201 Created`)**: the order in `DISPUTING` (its timer removed). A `Dispute` is created with the Renter as claimant, the Owner as respondent, the photos as `evidencePhotos`, the parts as `missingParts` and `timer.dueAt = now + disputeReplyHours`. The Owner gets a `DISPUTE` notification and the Admins a link to the case. The Owner's own way to complain stays `settle` with `DAMAGED`.

### 14b. Owner Reports the Toy Not Returned
- **Method / Path**: `POST /api/v1/rentals/:id/not-returned` (JSON), the Owner only.
- **Body**: `description` (5–500 characters).
- **When**: order `IN_USE`, at least `rental.notReturnedHours` (default 72, copied onto the order, GB-38) after the end of the last rental day; earlier is `409 NOT_RETURNED_TOO_EARLY` with `details.availableFrom`. The detail response carries this moment as `notReturnedFrom`.
- **Response (`201 Created`)**: the order in `DISPUTING` with `notReturned { lateDays, lateFee }`, the late fee counted up to the report. A `Dispute` (`NOT_RETURNED`) opens with the Renter as respondent; the reply window and the Admin ruling are the same as for damage. The late fee is only taken when the ruling is `RENTER_AT_FAULT`; the toy post is then hidden until the Owner shows it again.

### 15. View and Answer the Dispute (UC18)
- `GET /api/v1/rentals/:id/dispute` (either party): `{ id, code, status, reason, description, claimant, viewerRole, evidencePhotos, missingParts?, openedAt, replyDueAt, canRespond, response?, resolvedAt? }`. `404 DISPUTE_NOT_FOUND` when the order has none. The ruling and its amounts are in the order's `settlement.resolution`.
- `POST /api/v1/rentals/:id/dispute/response` (`multipart/form-data`), the respondent only (`403 FORBIDDEN_RENTAL_ACTION` for the claimant): `message` (10–1000 characters), `photos` (0–10 images). Once only (`409 DISPUTE_ALREADY_ANSWERED`), before the deadline (`409 DISPUTE_REPLY_CLOSED`). The dispute becomes `under_review` with `response { message, photos, respondedAt }`; the claimant and the Admins are notified.

### 16. Admin: Resolve Rental Disputes (UC19)
Mounted under `/api/v1/admin/disputes`, Admin only (`403 FORBIDDEN` otherwise).
- `GET /admin/disputes?status=open|resolved&page&limit`: paginated cases. `open` (default) is oldest first; `resolved` is newest first. Each item has the order, toy, both parties (with the Renter's trust score), `frozenAmount` (R + D), `claimant` and `replyDueAt`.
- `GET /admin/disputes/:id`: the case: the claim (`description`, `evidencePhotos`, `missingParts` when the reason is `MISSING_PARTS`), the reply (`response`, UC18) when given, the whole `rentalOrder` (handover photos of both sides, return photos and note, damage evidence), the status `history` and the `resolution` once decided.
- `POST /admin/disputes/:id/resolve`: body `{ ruling, compensationRate, adminDecision }`.
  - `ruling`: `RENTER_AT_FAULT`, `OWNER_AT_FAULT`, `UNDETERMINED` or `FAIR_WEAR_AND_TEAR`.
  - `compensationRate`: 0, 25, 50, 75 or 100. Above 0 only when the ruling puts the fault on the other side of the claim (`RENTER_AT_FAULT` for an Owner damage report). Owner claim: `K = rate × D`, at most `D − L`; Renter claim: `G = rate × R`.
  - `adminDecision`: 30–500 characters, sent to both parties.
  - Accepted once the respondent replied (UC18) or the reply deadline passed (`409 DISPUTE_REPLY_PENDING` before). One posting `rental:{id}:ruling` pays out the frozen R + D: `escrow −(R+D)`, `owner +(R−G−F'+L+K)`, `platform +F'` with `F' = p × (R−G)`, `renter +(D−L−K+G)`. The dispute becomes `resolved`, the order `COMPLETED` with `settlement.resolution`, and both parties get a `DISPUTE` notification. The same transaction writes an audit log entry `dispute.resolve` (target `DISPUTE`, details: order code, ruling, owner and renter amounts, platform fee, compensation, rent refund). A second decision is `409 DISPUTE_ALREADY_RESOLVED` (GB-26).

---

## Error Codes Reference

All error responses adhere to the standard envelope `{ "success": false, "error": { "code": "...", "message": "...", "details": ... } }`.

| Error Code | HTTP Status | Trigger Conditions |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid `days` (not an integer in 2..`rental.maxDays`), invalid ObjectId, note > 500 chars, description < 10 or > 1000 chars, invalid status/query, missing or blank cancel/reject reason (< 5 or > 500 chars) |
| `INVALID_IMAGE_UPLOAD` | 400 | Missing required photos (0 files), exceeded limit (> 10 files), or file size > 5 MB |
| `INVALID_IMAGE_FORMAT` | 400 | Uploaded file signature does not match JPEG, PNG, or WebP |
| `CANNOT_RENT_OWN_LISTING` | 403 | Owner attempts to rent their own toy listing |
| `USER_NOT_VERIFIED` | 403 | Renter has not completed identity verification (UC03) |
| `RENTER_RESTRICTED` | 403 | GB-29 / MSG28: the Renter's trust score is below `rental.minTrustScore` (default 50) and the toy's deposit is above `rental.trustDepositLimit` (default 500,000 VND). Toys with a deposit at or below the limit can still be rented |
| `FORBIDDEN_RENTAL_ACTION` | 403 | Party invokes an endpoint restricted to the opposite role (e.g. Renter calls `ship` or Owner calls `pay`) |
| `TOY_NOT_FOUND` | 404 | Toy listing does not exist, is inactive, or listingType is not 'rent' |
| `RENTAL_NOT_FOUND` | 404 | Rental order ID does not exist or caller is not a party to the order |
| `TOY_CURRENTLY_RENTED` | 409 | The toy already has a non-terminal rental order (also when two renters submit at once and one loses). Message: "Đồ chơi đang được thuê, vui lòng quay lại sau." |
| `RENTAL_CANCEL_USE_REJECT` | 409 | Owner attempts to cancel a `PENDING` order (must use reject instead) |
| `RENTAL_CANCEL_NOT_ALLOWED` | 409 | Cancelling an order in `SHIPPING`, `IN_USE`, `RETURNING` or `DISPUTING` (open a dispute instead) |
| `INVALID_RENTAL_TRANSITION` | 409 | Action cannot be performed in the current order status or deadline has expired |
| `DISPUTE_NOT_FOUND` | 404 | Admin: the dispute does not exist or is not a rental dispute; party: the order has no dispute |
| `DISPUTE_REPLY_PENDING` | 409 | Admin: the other party has not replied and the reply window is still open (`details.replyDueAt`) |
| `NOT_RETURNED_TOO_EARLY` | 409 | Owner reports the toy not returned before `notReturnedFrom` |
| `COMPLAINT_WINDOW_CLOSED` | 409 | Renter complaint more than `renterComplaintHours` (24h) after receipt |
| `DISPUTE_ALREADY_ANSWERED` | 409 | The respondent already replied to the dispute |
| `DISPUTE_REPLY_CLOSED` | 409 | The reply comes after the 72h deadline |
| `DISPUTE_ALREADY_RESOLVED` | 409 | Admin: the dispute already has a ruling |
| `INSUFFICIENT_BALANCE` | 409 | Renter wallet balance is insufficient to pay totalPayable. Returns `{ required, balance, shortfall }` |
| `VOUCHER_NOT_FOUND` | 404 | No voucher has this code |
| `VOUCHER_USED_UP` | 409 | "Used Up": the voucher has no uses left |
| `VOUCHER_DISABLED` | 409 | An Admin turned the voucher off |
| `VOUCHER_NOT_STARTED` / `VOUCHER_EXPIRED` | 409 | Outside `validFrom`–`validTo` |
| `MIN_ORDER_VALUE_NOT_MET` | 409 | Rental fee before discount is below `minOrderValue`. Returns `{ minOrderValue }` |
