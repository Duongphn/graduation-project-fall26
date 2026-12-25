# Toy box (UC38)

Toy box lists the toys a user owns through the platform, so the user is reminded when the children have outgrown them and can put them back on the market (rent, sell or donate) from a prefilled form.

- **Purchased**: a `PurchaseOrder` with status `COMPLETED` where the user is `buyerId`.
- **Received as a gift**: a `DonationRequest` with status `completed` where the user is `receiver.userId` (donations to an organization are not included).
- Rentals are not included: the renter gives the toy back.

Items are stored in `toy_box_items` with a **snapshot** of the original listing (title, description, condition, category, age range, price paid, image URLs). The seller may delete the old listing after the order, which also deletes its Cloudinary photos. An idempotent sync (one item per source order, index `source_unique`) creates any missing items. It runs in the scheduler job and on every `GET /toy-box`, so the purchase and donation flows are left untouched and existing completed orders show up without a backfill. An order whose toy was deleted before the sync ran is skipped, because its age range is unknown.

## Outgrown rule

A toy is **outgrown** when the user has at least one active child profile and **every** active profile is at least `ageRange.maxAge` years old, counted in months in Vietnam time (`isOutgrown` in `src/constants/toy-box.ts`). A user without child profiles is never reminded. The `12+` age group (`maxAge` 99) is never outgrown. Only `in_box` items can be outgrown.

## System Scheduler

`src/jobs/toy-box-reminder.job.ts` runs every `TOY_BOX_REMINDER_JOB_INTERVAL_MINUTES` (default 360) and can be turned off with `TOY_BOX_REMINDER_JOB_ENABLED=false`. It never runs when `NODE_ENV=test`. On each run it:

1. syncs the whole system;
2. finds the `in_box` items not reminded yet and applies the outgrown rule;
3. sends **one** `REMINDER` notification per user ("Đồ chơi đã chật tuổi", link `/toy-box`) and stamps `outgrownNotifiedAt`.

Each item is reminded at most once. The stamp is a conditional update, so two runs at the same time never send the same reminder twice. `REMINDER` notifications can be muted by the user.

## Routes

All routes are mounted at `/api/v1/toy-box` behind `authenticate` + `requireActor` (`401` signed out).

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | The user's Toy box, most recently acquired first (removed items are hidden). Query: `filter` = `all` (default) or `outgrown` |
| `GET` | `/:itemId/relist-draft` | Prefill for the relist form |
| `POST` | `/:itemId/relisted` | Link the new listing to the item. Body `{ "toyId": "<id>" }` |
| `DELETE` | `/:itemId` | Remove the item from the Toy box (the user no longer has it): it is no longer shown or reminded, and the sync never brings it back |

If the new listing is deleted, the item goes back to `in_box` the next time it is read, so the user can post the toy again. If that listing was sold or donated before it was deleted, the item stays `relisted` without `relistedToyId`, because the user no longer has the toy.

Errors: `404 TOY_BOX_ITEM_NOT_FOUND` (unknown item, another user's item, or a removed item); `409 TOY_BOX_ITEM_ALREADY_RELISTED` (draft or link on an item that was already relisted); `400 VALIDATION_ERROR` (bad id or `filter`).

### Relisting flow (frontend)

1. `GET /toy-box/:itemId/relist-draft` and fill the form.
2. The user picks rent / sell / donate, sets a new price and **uploads new photos**. The old photos are shown for reference only: two listings cannot share Cloudinary assets, because deleting one listing would delete the other's photos.
3. Create the listing with the existing `POST /toys` (rent / sell) or `POST /donation-posts` (donate). It goes through Admin moderation as usual.
4. `POST /toy-box/:itemId/relisted { toyId }`. The listing must belong to the user (`403 FORBIDDEN`), must be a new listing created after the toy was acquired and must not be the original listing (`400 RELIST_LISTING_INVALID`), and can be linked to only one item (`409 RELIST_LISTING_ALREADY_LINKED`). An unknown listing returns `404 LISTING_NOT_FOUND`.

### Relist draft

```json
{
  "itemId": "…",
  "title": "Lego Duplo",
  "description": "…",
  "condition": "like_new",
  "categoryId": "…",
  "categoryName": "Lắp ráp",
  "ageRange": { "minAge": 1, "maxAge": 3 },
  "originalListingType": "sell",
  "referencePrice": 200000,
  "referenceImageUrls": ["https://…"]
}
```

`categoryId` is `null` and `categoryName` is empty when the old category is hidden or deleted: the user must pick a category again.

## Toy box item object

`{ id, source: "purchase" | "donation", sourceId, originalToyId, acquiredAt, title, description, condition, categoryId, categoryName, ageRange, price, imageUrls, status: "in_box" | "relisted", outgrown, outgrownNotifiedAt?, relistedToyId?, relistedAs?, relistedAt? }`

`price` is the amount paid (0 for a gift). `outgrown` is computed when the request is made, from the user's current child profiles.
