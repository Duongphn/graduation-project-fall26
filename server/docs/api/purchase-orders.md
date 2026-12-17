# Purchase Orders — Cancel Before Shipping

All purchase routes are mounted under `/api/v1/purchase-orders` (`server/src/routes/purchase-order.routes.ts`). This page documents the cancel endpoint; the other purchase routes are described in that file's comments.

## Cancel Purchase Order

- **Method / Path**: `POST /api/v1/purchase-orders/:orderId/cancel`
- **Auth**: `authenticate` + `requireActor`. The actor must be the order's Buyer or Seller.
- **Body**:

  ```json
  { "reason": "Gia đình đổi kế hoạch, không cần nữa." }
  ```

  `reason` is trimmed, 5–500 characters. The other party sees it in the notification.

- **Policy** (`services/purchase-cancel-policy.ts`):

  | Status | Buyer | Seller |
  |---|---|---|
  | `PAID` | Allowed: 100% refund | Allowed: 100% refund |
  | `SHIPPING`, `DELIVERED`, `DISPUTING` | `409 PURCHASE_CANCEL_NOT_ALLOWED` | `409 PURCHASE_CANCEL_NOT_ALLOWED` |
  | `PENDING`, `COMPLETED`, `CANCELLED` | `409 INVALID_PURCHASE_TRANSITION` | `409 INVALID_PURCHASE_TRANSITION` |

  A `PAID` order past its ship deadline can still be cancelled while the timer job has not run yet.

- **Effects** (one transaction, shared with the ship-deadline job):
  - Escrow pays `pricing.totalPayable` (legacy orders: `price`) back to the Buyer's wallet, posting key `purchase_order_refund_<orderId>`. The job and a user cancel use the same key, so the money moves at most once.
  - The order becomes `CANCELLED` with `cancelledAt` and `cancellation { by, userId, reason }`; the timer is cleared. Orders cancelled by the job have `by: 'SYSTEM'`.
  - The listing's anti-double-sale lock is released (`quantity + 1`). Buyer cancels: the listing goes back to `active`. Seller cancels: it stays `hidden`, and the Seller can show it again with `POST /api/v1/toys/:toyId/show`.
  - The other party gets a `PURCHASE_ORDER` notification with the order code and the reason. The canceller gets none: they see the result on screen.

- **Response** `200`:

  ```json
  {
    "success": true,
    "message": "Đã hủy đơn mua. Tiền đã hoàn vào ví người mua.",
    "data": {
      "id": "…",
      "code": "PO261217-AB12C",
      "status": "CANCELLED",
      "cancelledAt": "2026-12-17T10:00:00.000Z",
      "cancellation": { "by": "BUYER", "reason": "Gia đình đổi kế hoạch, không cần nữa." }
    }
  }
  ```

  `data` is the full `PurchaseOrderDto`; only the changed fields are shown.

- **Errors**:

  | HTTP | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | `reason` missing, shorter than 5 or longer than 500 characters |
  | 400 | `INVALID_ORDER_ID` | `orderId` is not an ObjectId |
  | 403 | `FORBIDDEN` | The actor is neither the Buyer nor the Seller |
  | 404 | `ORDER_NOT_FOUND` | No such order |
  | 409 | `PURCHASE_CANCEL_NOT_ALLOWED` | The Seller has already shipped |
  | 409 | `INVALID_PURCHASE_TRANSITION` | Terminal or pending status, or the order changed meanwhile (shipped, or cancelled by the job) |
