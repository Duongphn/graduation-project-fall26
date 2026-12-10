# UC04 Toy Listings Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement UC04 backend APIs for Cloudinary-backed toy listing creation, image management, owner listing filters, editing, hiding, and deletion.

**Architecture:** Keep listing rules in the `toys` feature and Cloudinary integration behind an infrastructure adapter. UC04 consumes a typed `request.auth` actor supplied by future auth middleware, plus app-wired ports for identity verification and order lookups; it does not implement login or token issuance.

**Tech Stack:** Node.js 20+, TypeScript, Express 5, Mongoose 8, Cloudinary Node SDK, Multer memory storage.

**Spec:** `docs/superpowers/specs/2026-10-14-uc04-toy-listings-backend-design.md`

## Global Constraints

- Keep the auth integration seam explicit and leave login/token issuance out of scope.
- Keep Cloudinary calls behind an infrastructure adapter.
- Query existing order models through app-wired ports, not direct cross-feature imports.
- New listings start in `pending`; stored listing statuses use lowercase values.
- Rental requires a positive daily price and non-negative deposit; sell requires positive price and quantity `1`.
- Accept up to 10 images per listing, JPEG/PNG/WebP, at most 5 MB per image; validate actual file signatures.
- Hide/delete is blocked by any order outside `completed`, `rejected`, `cancelled`, or `expired` (case-insensitive at the adapter boundary).
- Keep client input from setting owner, status, or sold state; reject a supplied sell quantity other than `1`.
- Do not add or run tests under the current instruction; use typecheck/build and focused code review for implementation verification.

## Review Focus

- Missing or malformed authenticated actor must fail closed with `401`; it must never fall back to a client-supplied owner id.
- A verified actor must not edit another owner's listing; return `403` without changing listing or image assets.
- Spoofed MIME type, unsupported signature, more than 10 images, and a file over 5 MB must be rejected before Cloudinary upload.
- Image upload or database failure must not silently leave orphaned newly uploaded assets or delete existing assets prematurely.
- Every non-terminal order status, including `disputing`, must block hide/delete; only the four terminal statuses may allow them.

---

### Task 1: Define actor, listing, and integration-port contracts

**Files:**
- Modify: `server/src/features/toys/toys.model.ts`
- Create: `server/src/shared/contracts/request-actor.ts`
- Create: `server/src/features/toys/toy-listing.ports.ts`

**Interfaces:**
- Produce `RequestActor = { userId: string; actorType: 'USER' }` and Express request augmentation `auth?: RequestActor`.
- Produce `ToyListingPorts` with `isVerifiedUser(userId: string): Promise<boolean>`, `categoryExists(categoryId: string): Promise<boolean>`, `hasUnfinishedOrder(toyId: string): Promise<boolean>`, and `getSoldToyIds(toyIds: string[]): Promise<Set<string>>`.
- Produce `ListingFilterStatus = 'pending' | 'active' | 'hidden' | 'sold'` and `ToyListingDto` with the persisted listing fields, `quantity: 1` for sell listings, and derived response status.
- Keep ports limited to UC04 reads; their Mongo adapters are wired in Task 5.

- [ ] Convert the toy model from CommonJS to the repository's TypeScript ES module style while retaining its existing index names and location fields.
- [ ] Keep location data when present, but do not require location on UC04 create because UC04 has no location input.
- [ ] Add `ageRange: { minAge: number; maxAge: number }`, `images: { url: string; publicId: string }[]`, and quantity defaulting to `1`; retain existing `priceOrRate` and `depositPrice` storage fields for compatibility.
- [ ] Declare listing types `rent | sell` and stored statuses `pending | active | hidden`; do not persist `sold` as an editable state.
- [ ] Add the actor contract and narrow listing ports with the signatures above.
- [ ] Use normalized lowercase status comparisons in consumers; do not change rental/purchase lifecycle behavior.

### Task 2: Add image validation and Cloudinary adapter

**Files:**
- Modify: `server/package.json`
- Create: `server/src/infrastructure/cloudinary/cloudinary-client.ts`
- Create: `server/src/infrastructure/cloudinary/cloudinary-image-storage.ts`
- Create: `server/src/features/toys/toy-image-upload.ts`

**Interfaces:**
- `ToyImageStorage.upload(buffer: Buffer, mimeType: string): Promise<{ url: string; publicId: string }>`
- `ToyImageStorage.delete(publicIds: string[]): Promise<void>`
- `validateToyImage(buffer: Buffer, mimeType: string): 'image/jpeg' | 'image/png' | 'image/webp'`
- `toyImageUpload: RequestHandler` parses at most 10 in-memory files, each at most 5 MB; it does not upload to Cloudinary.

- [ ] Add the official `cloudinary` SDK, `multer`, and `@types/multer` dependency; keep credential values out of source control.
- [ ] Configure Cloudinary from `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in a dedicated infrastructure module.
- [ ] Implement upload-stream and destroy operations, returning secure URLs and public ids.
- [ ] Configure Multer memory storage with a 10-file/5-MB-per-file limit.
- [ ] Validate the allowed MIME and corresponding JPEG/PNG/WebP signature before any Cloudinary call; reject mismatches and unsupported file data with an `AppError`.

### Task 3: Implement listing validation and domain service

**Files:**
- Create: `server/src/features/toys/toy-listing.schemas.ts`
- Create: `server/src/features/toys/toy-listing.service.ts`
- Modify: `server/src/features/toys/toys.model.ts`

**Interfaces:**
- `CreateToyListingInput` includes `listingType`, `title`, `description`, `categoryId`, `ageRange`, `condition`, and relevant price fields; it excludes owner and status.
- `UpdateToyListingInput` is a partial create input with owner, status, and quantity omitted; `ToyListingDto` is the output shape defined in Task 1.
- `ToyListingService` constructor is `(ports: ToyListingPorts, imageStorage: ToyImageStorage)`.
- `ToyListingService.create(actor: RequestActor, input: CreateToyListingInput, files: Express.Multer.File[]): Promise<ToyListingDto>`
- `ToyListingService.listMine(actor: RequestActor, query: { status?: ListingFilterStatus; page: number; limit: number }): Promise<{ items: ToyListingDto[]; page: number; limit: number; total: number }>`
- `ToyListingService.update(actor: RequestActor, toyId: string, input: UpdateToyListingInput, files: Express.Multer.File[], removeImagePublicIds: string[]): Promise<ToyListingDto>`
- `ToyListingService.hide(actor: RequestActor, toyId: string): Promise<ToyListingDto>`
- `ToyListingService.delete(actor: RequestActor, toyId: string): Promise<void>`

- [ ] Validate non-empty title, description, condition; valid ObjectId/category; and integer `ageRange` values with `minAge <= maxAge`.
- [ ] Treat age range values as whole years in the API; persist `{ minAge, maxAge }`.
- [ ] Enforce rent price > 0 and deposit >= 0; reject sell-only/rent-only price fields when inconsistent with listing type.
- [ ] Enforce sell price > 0 and persist quantity as `1`; reject a provided quantity unless it equals `1`.
- [ ] In `create`, require `actorType === 'USER'`, a verified user, valid category, and at least one image; upload images and compensate by deleting new Cloudinary assets if database creation fails.
- [ ] In `update`, load by id, require ownership, apply only editable fields, preserve at least one image, upload additions, update the database, then delete removed image assets; clean up only newly uploaded images on database failure.
- [ ] In `hide` and `delete`, check `hasUnfinishedOrder` before mutation; return `409` when any unfinished order exists.
- [ ] In `delete`, remove the listing first, then delete its Cloudinary assets; report storage cleanup failure as a distinct operational error and log affected public ids.
- [ ] In `listMine`, return only actor-owned records; derive `sold` from completed purchase order ids and implement the `sold` filter without persisting a client-editable sold state.
- [ ] Map `priceOrRate` to the API's rental/day price for `rent` and sell price for `sell`; map `depositPrice` only for `rent`.

### Task 4: Add UC04 HTTP routes and controllers

**Files:**
- Create: `server/src/features/toys/toy-listing.controller.ts`
- Create: `server/src/features/toys/toy-listing.routes.ts`
- Create: `server/src/shared/middleware/require-actor.ts`

**Interfaces:**
- `requireActor: RequestHandler` checks `request.auth` and returns `401` when absent.
- The image parsing middleware is `toyImageUpload` from Task 2; the controller invokes service validation/upload after parsing.
- Routes: `POST /toys`, `GET /toys/mine`, `PATCH /toys/:toyId`, `POST /toys/:toyId/hide`, `DELETE /toys/:toyId`.
- Controllers delegate to `ToyListingService`; use the existing `{ error: { code, message, details } }` error format through `AppError` and the existing error handler.

- [ ] Add `requireActor` without parsing tokens or accepting identity from headers/body; future auth middleware will populate `request.auth`.
- [ ] Parse and validate pagination (`page` defaults to 1, `limit` defaults to 20 and caps at 100) and the four allowed status filters.
- [ ] Bind multipart image fields to create/update and parse `removeImagePublicIds` as a JSON string array on update.
- [ ] Keep `ownerId`, `status`, `sold`, and arbitrary quantity out of controller-accepted editable fields.
- [ ] Return `201` for create, `200` for read/update/hide, and `204` for delete.

### Task 5: Wire adapters, configuration, and API router

**Files:**
- Modify: `server/src/app/router.ts`
- Modify: `server/src/config/env.ts`
- Modify: `server/.env.example`
- Create: `server/src/app/toy-listing-dependencies.ts`

**Interfaces:**
- `createToyListingDependencies(): { service: ToyListingService; imageStorage: ToyImageStorage }` wires model adapters and Cloudinary storage.
- Identity adapter queries a `verified` identity-verification record for `userId`; category adapter requires category `status === 'active'`.
- Rental and purchase adapters implement unfinished-order checks and sold listing lookup using their existing model files.

- [ ] Adapt legacy CommonJS Mongoose imports at the composition root; convert a legacy model to an ES module only if TypeScript/NodeNext cannot import it cleanly.
- [ ] Implement terminal order statuses case-insensitively as `completed`, `rejected`, `cancelled`, and `expired`; treat all others, including `disputing`, as unfinished.
- [ ] Derive sold listing ids only from purchase orders with status `completed`.
- [ ] Validate Cloudinary environment values when constructing the storage adapter and document the three variables in `.env.example`.
- [ ] Mount toy listing routes at `/api/v1/toys` with actor middleware and wired service dependencies.
- [ ] Run `npm run typecheck` and `npm run build` in `server`; inspect the resulting diff for consistency with the spec. Do not add or run tests unless requested.

## Scope self-review

- Multiple upload and format/size validation: Task 2.
- Create fields, age range, condition, rent/sell price rules, quantity: Tasks 1 and 3.
- Edit, hide, delete, and unfinished-order conflict behavior: Task 3.
- My listings and Pending/Active/Hidden/Sold filter: Tasks 1 and 3.
- Cloudinary lifecycle and credentials: Tasks 2 and 5.
- Verified actor and owner boundary without authentication implementation: Tasks 1, 3, 4, and 5.
- Routes, errors, and pagination: Task 4.

