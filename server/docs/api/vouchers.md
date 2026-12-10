# Vouchers (UC09, UC36)

Admins issue discount codes for rental orders; renters enter a code when paying a rental order. A voucher works on any owner's rental listing. The discount comes out of the platform's share: the owner still receives the full rental fee. A cancelled paid order gives the voucher use back. Using a voucher is documented in [rentals.md](rentals.md) (`POST /rentals/:id/voucher-preview`, `POST /rentals/:id/pay`). Vouchers never apply to purchase orders.

All routes below are mounted at `/api/v1/admin/vouchers` behind `authenticate` + `requireAdmin` (`401` signed out, `403 FORBIDDEN` for non-admins). Every change writes an audit log entry (`voucher.create`, `voucher.update`, `voucher.disable`, target `VOUCHER`).

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | Paginated list, newest first. Query: `page`, `limit` (≤ 100, default 20), `status` (`active` / `used_up` / `disabled`), `q` (part of the code) |
| `POST` | `/` | Create a voucher (`201`) |
| `PATCH` | `/:id` | Edit a voucher |
| `POST` | `/:id/disable` | Turn a voucher off |

## Create

```json
{
  "code": "SUMMER-10",
  "discountType": "percentage",
  "discountValue": 10,
  "maxDiscount": 50000,
  "minOrderValue": 100000,
  "quantity": 20,
  "validFrom": "2026-12-01T00:00:00Z",
  "validTo": "2026-12-31T23:59:59Z"
}
```

- `code`: 4–20 characters, letters, digits, `-` or `_`; stored upper-case and unique (`409 VOUCHER_CODE_TAKEN`).
- `discountType`: `percentage` (1–100) or `fixed` (VND). `maxDiscount` caps a percentage discount.
- `minOrderValue`: compared with the rental fee before discount, deposit excluded.
- `validTo` must be after `validFrom` (`400 VALIDATION_ERROR`) and after the current time: a voucher whose period is already over is refused with `400 VOUCHER_PERIOD_ENDED` (details on `validTo`).

## Edit

Same fields except `code`, plus `status: "active" | "disabled"`; `maxDiscount: null` removes the cap. `quantity` cannot go below `usedCount` (`400 INVALID_QUANTITY`). A running voucher cannot get a `validTo` in the past (`400 VOUCHER_PERIOD_ENDED`; disable it instead); a voucher that has already ended can still be edited with its old end date, or extended to a future one. The status `used_up` is never set by hand: it follows `usedCount >= quantity`, so lowering `quantity` to `usedCount` makes the voucher `used_up` and raising it reopens it. Unknown id: `404 VOUCHER_NOT_FOUND`.

## Voucher object

`{ id, code, discountType, discountValue, minOrderValue, maxDiscount?, quantity, usedCount, remaining, validFrom, validTo, status, createdAt, updatedAt }`
