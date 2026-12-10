# Backend MVC Restructure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair the broken toy-catalog merge, then move `server/src` from the feature-based layout to a layered MVC layout without changing behavior.

**Architecture:** Files move with `git mv` into `routes/ controllers/ services/ repositories/ models/ validations/ middlewares/ interfaces/ types/ constants/ integrations/ sockets/ utils/`. Dependency injection is kept: `container.ts` builds adapters and services, `routes/index.ts` turns services into routers, `app.ts` exposes `createApp(overrides?)`.

**Tech Stack:** Node ≥20, TypeScript 5.9 (ESM, `.js` import suffixes), Express 5, Mongoose 8, Zod 4, Vitest 5, Supertest, ESLint 9 (typescript-eslint).

**Spec:** `docs/superpowers/specs/2026-10-27-backend-mvc-restructure-design.md`

## Global Constraints

- **Never run `git commit` yourself.** Every "Commit" step is an instruction block for the user to run. Never stage or commit anything under `docs/superpowers/`.
- No behavior change except `GET /toys/showcase` (spec D3). Response bodies, status codes, error codes and Vietnamese messages stay byte-identical.
- Exported identifiers keep their names (`UsersService`, `createUsersRouter`, `AtlasToyCatalogRepository`…). Mongoose model names passed to `mongoose.model(...)` do not change.
- Files are named `<singular-kebab-name>.<layer>.ts`. All relative imports end in `.js`.
- Use `git mv` for every move so history follows the file.
- A task is done only when, in `server/`: `npm run typecheck` exits 0, `npm test` shows the baseline count from Task 1 (or more), `npm run lint` exits 0.
- Work on a dedicated branch: `git switch -c refactor/backend-mvc-structure` (user runs it before Task 1).

## Review Focus

1. `GET /api/v1/toys/mine` without a token must return 401, not 400/404 from the catalog's `/:toyId` → test in Task 1 (`API router mount order`).
2. `GET /api/v1/toys/showcase` must not be captured by `GET /:toyId` → test in Task 1.
3. Guests (no token) must still get 200 from `GET /api/v1/toys`, `/toys/showcase`, `/toys/:toyId`, `/toys/:toyId/availability` → tests in Task 1.
4. Missing Cloudinary env: avatar/identity storages fall back to mocks, toy image storage throws `CLOUDINARY_NOT_CONFIGURED` → existing test in `toy-listing-review-fixes.test.ts`, retargeted in Task 6.
5. Production entry point resolves every import after the move → `npm run build && node dist/server.js` smoke check in Task 7.

---

## File map (old → new)

| Old (`server/src/…`) | New (`server/src/…`) |
|---|---|
| `app/server.ts` | `server.ts` |
| `app/create-app.ts` | `app.ts` |
| `app/router.ts` | `routes/index.ts` |
| `app/uc03-dependencies.ts`, `app/toy-listing-dependencies.ts`, `app/toy-catalog-dependencies.ts` | `container.ts` + `integrations/cloudinary/default-storages.ts` + `repositories/toy-listing.repository.ts` + `repositories/toy-catalog.repository.ts` |
| `infrastructure/database/mongoose.ts` | `config/database.ts` |
| `infrastructure/cloudinary/*` | `integrations/cloudinary/*` (same file names) |
| `infrastructure/email/mailer.ts` | `integrations/email/mailer.ts` |
| `infrastructure/events/identity-verification-events.ts` | `integrations/events/identity-verification-events.ts` |
| `infrastructure/realtime/socket.ts` | `sockets/socket.ts` |
| `infrastructure/mongodb/atlas-toy-catalog.repository.ts` | `repositories/atlas-toy-catalog.repository.ts` |
| `shared/errors/app-error.ts` | `utils/app-error.ts` |
| `shared/contracts/{actor,request-actor,order-status-change}.ts` | `types/{actor,request-actor,order-status-change}.ts` |
| `shared/middleware/*.ts` | `middlewares/*.ts` (same file names) |
| `features/auth/domain/auth.types.ts` | `types/auth.types.ts` |
| `features/toys/toy-catalog.types.ts` | `types/toy-catalog.types.ts` |
| `features/{donation_requests,purchase_orders,rental_orders}/domain/*-status.ts` | `constants/{donation-status,resale-order-status,rental-order-status}.ts` |
| `features/*/*.ports.ts` | `interfaces/{identity-verification,user,toy-catalog,toy-listing}.ports.ts` |
| `features/*/*.schemas.ts`, `auth.validation.ts` | `validations/{identity-verification,toy-catalog,toy-listing,auth}.validation.ts` |
| `features/toys/toy-catalog.repository.ts` | `repositories/toy-catalog.repository.ts` |
| upload files (`toy-image-upload.ts`, `user-avatar-upload.ts`, `identity-verification-upload.ts`) | buffer validators → `utils/image-validation.ts`; multer `RequestHandler`s → `middlewares/upload.middleware.ts` |
| `features/X/X.{service,controller,routes}.ts` | `services/`, `controllers/`, `routes/` with singular names (`users.service.ts` → `user.service.ts`, `categories.routes.ts` → `category.routes.ts`, `toy-catalog.*`, `toy-listing.*`, `identity-verification.*`, `auth.*`, `health.routes.ts`) |
| `features/*/<plural_snake>.model.ts` | `models/<singular-kebab>.model.ts` (list in Task 4) |
| `features/*/README.md` | `server/docs/models.md` (Task 4); `features/README.md` dropped |
| `features/auth/index.ts` | deleted (barrel no longer used) |

---

### Task 1: Repair the broken merge (spec D3)

**Files:**
- Modify: `server/src/features/users/users.model.ts`
- Modify: `server/src/features/toys/toy-catalog.service.ts`, `toy-catalog.controller.ts`, `toy-catalog.routes.ts`
- Modify: `server/src/app/toy-catalog-dependencies.ts`, `server/src/app/router.ts`
- Modify: `frontend/src/features/home/home-api.ts:45`
- Test: `server/tests/toy-catalog-api.test.ts`

**Interfaces:**
- Produces:
  - `class ToyCatalogService { constructor(readPort: ToyCatalogReadPort, repository: ToyCatalogRepository, ports: ToyCatalogPorts, now: () => Date = () => new Date()); search(q: ToySearchQuery): Promise<ToySearchResult>; getDetail(id: string): Promise<ToyDetailDto>; getAvailability(id: string, from: Date, to: Date): Promise<{ periods: OccupiedRentalPeriod[] }>; list(q: ToyCatalogQuery): Promise<ToyCatalogPage> }`
  - `class ToyCatalogController { search; getDetail; getAvailability; list }` (all `(req, res, next) => Promise<void>`), plus exported `parseToyCatalogQuery`, `DEFAULT_CATALOG_LIMIT = 20`, `MAX_CATALOG_LIMIT = 100`.
  - `createToyCatalogRouter(service, controller?)` registering, in this order: `GET /` → `search`, `GET /showcase` → `list`, `GET /:toyId/availability` → `getAvailability`, `GET /:toyId` → `getDetail`.
  - `createToyCatalogDependencies(options?: { readPort?: ToyCatalogReadPort; repository?: ToyCatalogRepository; ports?: ToyCatalogPorts }): { service: ToyCatalogService; router: Router }`
  - `createApiRouter(deps?: { toyListingDependencies?; toyCatalogDependencies?; uc03Dependencies? }): Router`

- [ ] **Step 1: Repair `users.model.ts`**

Keep one `import mongoose, { type Model, Schema } from 'mongoose';`. The schema keeps every field from both versions once: `phone, email, passwordHash, fullName, avatar, googleId, role, status, verificationStatus, address, idCardNumber, trust.score, trust.review.requestedAt, lock.until`. Indexes, each once: `phone_unique`, `email_unique`, `google_id_unique`, `admin_user_list`, `trust_review_queue`, `lock_expiry`, `user_verified_idcard_unique` (definitions as in the fragment after line 97). `IUser` = the later, fuller interface plus `trust?: { score?: number; review?: { requestedAt?: Date } }` and `lock?: { until?: Date }`. Single export: `export const User: Model<IUser> = (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>('User', userSchema); export default User;`

- [ ] **Step 2: Merge `toy-catalog.service.ts`**

One class with the constructor above. `search`/`getDetail`/`getAvailability` bodies come from the first half (lines 14–97), `list`/`findPopular`/`toPublicDto`/`POPULAR_WINDOW_DAYS` from the second half. One import block.

- [ ] **Step 3: Merge `toy-catalog.controller.ts` and `toy-catalog.routes.ts`**

Controller: one class with `search`, `getDetail`, `getAvailability` (first half) and `list` (second half); `parseToyCatalogQuery` and its helpers stay in this file for now (moved in Task 5). Routes: the four routes in the order listed under Interfaces; update the doc comment to say `/mine` is served by the listing router mounted first.

- [ ] **Step 4: Repair `app/toy-catalog-dependencies.ts`**

Options `{ readPort?, repository?, ports? }`; defaults `new AtlasToyCatalogRepository()`, `new MongoToyCatalogRepository()`, and the inline `getSoldToyIds`/`getRentalCountsSince` ports from the second half. `new ToyCatalogService(readPort, repository, ports)`. Returns `{ service, router }`.

- [ ] **Step 5: Repair `app/router.ts`**

Single `export interface ApiRouterDependencies { toyListingDependencies?; toyCatalogDependencies?; uc03Dependencies? }` and single `createApiRouter(deps?: ApiRouterDependencies)`. Mount order: health, auth, `/categories`, then `/toys` → **toyListing router first**, then toyCatalog router (replace the old comment with: listing router uses `requireActor` per route, so guests still reach the catalog; it goes first so `/mine` is not read as `:toyId`), then `/users` and `/identity-verifications` as today. Keep `export const apiRouter = createApiRouter();`.

- [ ] **Step 6: Repair `tests/toy-catalog-api.test.ts`**

Merge the two halves into one file with one import block. In the search/detail half, construct `new ToyCatalogService(mockPort, createFakeRepository([]), noopPorts)` where `noopPorts = { getSoldToyIds: async () => [], getRentalCountsSince: async () => new Map() }`. In the showcase half, `setup()` passes `readPort: mockReadPort` too, and every request path `GET /api/v1/toys?…` becomes `GET /api/v1/toys/showcase?…`; rename the describe to `GET /api/v1/toys/showcase (home showcase)`. Add to `API router mount order` (which builds the full router with a fake `readPort` and fake repository):

```ts
it('serves GET /toys/showcase publicly and does not treat it as a toyId', async () => {
  const res = await request(createAppWithFullRouter()).get('/api/v1/toys/showcase');
  expect(res.status).toBe(200);
  expect(res.body).toHaveProperty('items');
  expect(res.body).not.toHaveProperty('suggestions');
});

it('serves toy detail and availability publicly', async () => {
  const app = createAppWithFullRouter();
  const detail = await request(app).get(`/api/v1/toys/${SAMPLE_TOY_ID}`);
  const availability = await request(app)
    .get(`/api/v1/toys/${SAMPLE_TOY_ID}/availability`)
    .query({ from: '2026-10-01', to: '2026-10-31' });
  expect(detail.status).toBe(200);
  expect(availability.status).toBe(200);
});
```

`SAMPLE_TOY_ID` is the id the fake `readPort.findActiveDetail` returns a detail for. Use the `from`/`to` query names that `validateAvailabilityQuery` in `toy-catalog.schemas.ts` reads. The existing `still requires authentication for the listing routes` test (`/toys/mine` → 401) must stay.

- [ ] **Step 7: Point the frontend home page at the showcase**

`frontend/src/features/home/home-api.ts`: `httpClient.get<PublicToysPage>('/toys', { params })` → `'/toys/showcase'`, and the doc comment above it to `GET /toys/showcase`.

- [ ] **Step 8: Verify and record the baseline**

Run in `server/`: `npm run typecheck` → exit 0. `npm test` → `Test Files 11 passed (11)`; **write down the `Tests N passed` number: this is the baseline for every later task.** `npm run lint` → exit 0 (fix only errors in files touched in this task). In `frontend/`: `npm run build` → exit 0.

- [ ] **Step 9: Commit (user runs)**

```bash
git add server/src/features/users/users.model.ts server/src/features/toys server/src/app server/tests/toy-catalog-api.test.ts frontend/src/features/home/home-api.ts
git commit -m "fix(server): repair toy catalog merge and move home showcase to GET /toys/showcase"
```

---

### Task 2: Rename `Frontend/` to `frontend/`

**Files:**
- Rename: `Frontend/` → `frontend/` (git index only; the disk folder is already lowercase)
- Modify: `.github/workflows/ci.yml:52,62`

- [ ] **Step 1: Two-step rename (case-insensitive filesystem)**

From the repo root: `git mv Frontend frontend-tmp` then `git mv frontend-tmp frontend`.

- [ ] **Step 2: Update CI**

`ci.yml`: `working-directory: Frontend` → `frontend`; `cache-dependency-path: Frontend/package-lock.json` → `frontend/package-lock.json`. The job display name may stay "Frontend (Lint, Test, Build)".

- [ ] **Step 3: Verify**

`git ls-files | grep -c '^Frontend/'` → `0`; `git ls-files | grep -c '^frontend/'` → `184` (or more if Task 1 added files).

- [ ] **Step 4: Commit (user runs)**

```bash
git add -A frontend Frontend .github/workflows/ci.yml
git commit -m "chore: rename Frontend folder to frontend"
```

---

### Task 3: Move foundations (config, utils, types, constants, interfaces, middlewares, integrations, sockets)

**Files:** every row of the file map from `infrastructure/database` down to `features/*/*.ports.ts`, plus the upload split. Modify every importer in `src/` and `tests/`.

**Interfaces:**
- Produces:
  - `utils/image-validation.ts`: `validateToyImage(buffer, mimeType?): AllowedToyImageMimeType`, `validateIdentityImageBuffer(...)` (same signature as today), `AllowedToyImageMimeType`, `AllowedIdentityImageMimeType`, and any private constants they use. Bodies unchanged.
  - `middlewares/upload.middleware.ts`: `toyImageUpload`, `userAvatarUpload`, `identityVerificationUpload` (`RequestHandler`, bodies unchanged).
  - `interfaces/identity-verification.ports.ts`, `interfaces/user.ports.ts`, `interfaces/toy-catalog.ports.ts`, `interfaces/toy-listing.ports.ts`: contents unchanged.

- [ ] **Step 1: `git mv` every file in the map rows for this task**

Ports: `features/identity_verifications/identity-verification.ports.ts` → `interfaces/identity-verification.ports.ts`; `features/users/users.ports.ts` → `interfaces/user.ports.ts`; `features/toys/toy-catalog.ports.ts` → `interfaces/toy-catalog.ports.ts`; `features/toys/toy-listing.ports.ts` → `interfaces/toy-listing.ports.ts`.

- [ ] **Step 2: Split the three upload files**

`git mv features/toys/toy-image-upload.ts utils/image-validation.ts`; append the validator from `identity-verification-upload.ts` and its types; create `middlewares/upload.middleware.ts` with the three multer handlers; delete the two remaining upload files. If a handler needs a validator, it imports it from `../utils/image-validation.js`.

- [ ] **Step 3: Fix imports**

Run `npm run typecheck`; fix every "Cannot find module" in `src/` and `tests/` (tests import `CloudinaryIdentityStorage`, `errorHandler`, `RequestActor`, ports, `validateToyImage`, `AppError`, middlewares). Repeat until exit 0.

- [ ] **Step 4: Verify**

`npm run typecheck` → 0; `npm test` → baseline; `npm run lint` → 0.

- [ ] **Step 5: Commit (user runs)**

```bash
git add -A server/src server/tests
git commit -m "refactor(server): move config, utils, types, constants, interfaces, middlewares and integrations to MVC folders"
```

---

### Task 4: Move models

**Files:** create `server/src/models/index.ts`; move all models; rewrite `order-status-history.model.ts`.

Rename map (`features/<dir>/<file>` → `models/<file>`):
`ai_requests/ai_requests.model.ts` → `ai-request.model.ts`; `audit_logs/audit_logs.model.ts` → `audit-log.model.ts`; `categories/categories.model.ts` → `category.model.ts`; `conversations/…` → `conversation.model.ts`; `disputes/…` → `dispute.model.ts`; `donation_requests/…` → `donation-request.model.ts`; `identity_verifications/identity_verifications.model.ts` → `identity-verification.model.ts`; `messages/…` → `message.model.ts`; `notifications/…` → `notification.model.ts`; `organizations/…` → `organization.model.ts`; `otp_requests/…` → `otp-request.model.ts`; `payments/…` → `payment.model.ts`; `purchase_orders/…` → `purchase-order.model.ts`; `refresh_tokens/…` → `refresh-token.model.ts`; `rental_orders/…` → `rental-order.model.ts`; `reviews/…` → `review.model.ts`; `system_settings/…` → `system-setting.model.ts`; `toys/toys.model.ts` → `toy.model.ts`; `users/users.model.ts` → `user.model.ts`; `violation_reports/…` → `violation-report.model.ts`; `vouchers/…` → `voucher.model.ts`; `wallet_transactions/…` → `wallet-transaction.model.ts`; `wallets/…` → `wallet.model.ts`; `withdrawal_requests/…` → `withdrawal-request.model.ts`.

**Interfaces:**
- Produces: `models/index.ts` re-exporting each model's default export under its current export name (`User`, `IdentityVerification`, `Toy`, `Category`, `RentalOrder`, `PurchaseOrder`, `OrderStatusHistory`, …) and its `I<Name>` type where one exists.
- `models/order-status-history.model.ts`: ESM TypeScript, `export interface IOrderStatusHistory`, `export const OrderStatusHistory: Model<IOrderStatusHistory>` registered as `'OrderStatusHistory'`, `export default OrderStatusHistory`.

- [ ] **Step 1: `git mv` each model per the map**

- [ ] **Step 2: Rewrite order status history**

`git mv features/order_status_history/order_status_history.model.ts models/order-status-history.model.ts`; `git rm features/order_status_history/order-status-history.model.ts` (empty). Convert to `import mongoose, { type Model, Schema } from 'mongoose'` with the same fields, `timestamps` option and `order_timeline` index; use the `mongoose.models.OrderStatusHistory || mongoose.model(...)` guard like `user.model.ts`.

- [ ] **Step 3: Add a model registration test**

In `tests/models.test.ts`:

```ts
import * as models from '../src/models/index.js';

it('registers OrderStatusHistory with the order_timeline index', () => {
  expect(models.OrderStatusHistory.modelName).toBe('OrderStatusHistory');
  const names = models.OrderStatusHistory.schema.indexes().map(([, o]) => o.name);
  expect(names).toContain('order_timeline');
});
```

Run `npx vitest run tests/models.test.ts` → PASS after Step 4.

- [ ] **Step 4: Create `models/index.ts`, fix imports, verify**

`npm run typecheck` → 0; `npm test` → baseline + 1; `npm run lint` → 0.

- [ ] **Step 5: Consolidate module READMEs into `server/docs/models.md`**

One `##` section per model (new file name as heading), body = that module's README content with paths updated; `features/README.md` content is superseded by Task 8 and is dropped. `git rm server/src/features/README.md server/src/features/*/README.md`.

- [ ] **Step 6: Commit (user runs)**

```bash
git add -A server/src server/tests server/docs/models.md
git commit -m "refactor(server): move models into models/ with singular kebab-case names"
```

---

### Task 5: Move validations, repositories, services, controllers, routes

**Files:**
- Move: `features/identity_verifications/identity-verification.schemas.ts` → `validations/identity-verification.validation.ts`; `features/toys/toy-catalog.schemas.ts` → `validations/toy-catalog.validation.ts`; `features/toys/toy-listing.schemas.ts` → `validations/toy-listing.validation.ts`; `features/auth/auth.validation.ts` → `validations/auth.validation.ts`
- Move: `features/toys/toy-catalog.repository.ts` → `repositories/toy-catalog.repository.ts`; `infrastructure/mongodb/atlas-toy-catalog.repository.ts` → `repositories/atlas-toy-catalog.repository.ts`
- Create: `repositories/toy-listing.repository.ts`
- Move services/controllers/routes per the file map; create `controllers/category.controller.ts`, `services/category.service.ts`
- Test: `tests/category-api.test.ts`

**Interfaces:**
- Produces:
  - `parseToyCatalogQuery`, `DEFAULT_CATALOG_LIMIT`, `MAX_CATALOG_LIMIT` move from the controller to `validations/toy-catalog.validation.ts`; the controller imports them.
  - `repositories/toy-catalog.repository.ts`: adds `export function createToyCatalogPorts(): ToyCatalogPorts` (the inline ports from `toy-catalog-dependencies.ts`, with `COMPLETED_STATUS_REGEX` and `NOT_COUNTED_RENTAL_STATUS_REGEX`).
  - `repositories/toy-listing.repository.ts`: `export function createToyListingPorts(): ToyListingPorts` (the inline ports from `toy-listing-dependencies.ts`, with its four regex constants).
  - `services/category.service.ts`: `export class CategoryService { constructor(categoryModel = Category); listActive(): Promise<CategoryDto[]> }` with the query, sort and mapping from `categories.routes.ts`; `CategoryDto` moves to `types/category.types.ts`.
  - `controllers/category.controller.ts`: `export class CategoryController { constructor(service = new CategoryService()); list(req, res, next) }`; responds `200` with the array, exactly as today.
  - `routes/category.routes.ts`: `export const categoriesRouter = Router(); categoriesRouter.get('/', new CategoryController().list)`.
  - `routes/health.routes.ts`, `routes/auth.routes.ts`: moved unchanged.
  - The `app/*-dependencies.ts` files keep working for now and import from the new locations, using `createToyCatalogPorts()`/`createToyListingPorts()`.

- [ ] **Step 1: Write the failing category test**

`tests/category-api.test.ts`: build `express()`, mount `new CategoryController(new CategoryService(fakeModel)).list` on `GET /api/v1/categories`, then `errorHandler`, where `fakeModel.find()` returns an object whose `.sort().lean()` resolves to `[{ _id: id1, name: 'B', slug: 'b', parent_id: null }, { _id: id2, name: 'A', slug: 'a', parent_id: id1 }]`. Assert status 200 and body `[{ id: String(id1), name: 'B', slug: 'b', parentId: null }, { id: String(id2), name: 'A', slug: 'a', parentId: String(id1) }]`, and that `find` was called with `{ status: { $regex: /^active$/i } }` and `sort` with `{ displayOrder: 1, name: 1 }`.

Run `npx vitest run tests/category-api.test.ts` → FAIL (module not found).

- [ ] **Step 2: `git mv` validations and repositories; extract `createToyCatalogPorts` / `createToyListingPorts`; move `parseToyCatalogQuery`**

- [ ] **Step 3: `git mv` services, controllers, routes; create category service/controller; slim `category.routes.ts`**

- [ ] **Step 4: Fix imports and verify**

`npx vitest run tests/category-api.test.ts` → PASS. `npm run typecheck` → 0; `npm test` → baseline + 2; `npm run lint` → 0.

- [ ] **Step 5: Commit (user runs)**

```bash
git add -A server/src server/tests
git commit -m "refactor(server): move validations, repositories, services, controllers and routes to MVC folders"
```

---

### Task 6: container.ts, app.ts, server.ts; switch tests to createApp

**Files:**
- Create: `server/src/container.ts`, `server/src/integrations/cloudinary/default-storages.ts`
- Move: `app/create-app.ts` → `app.ts`, `app/server.ts` → `server.ts`, `app/router.ts` → `routes/index.ts`
- Delete: `app/uc03-dependencies.ts`, `app/toy-listing-dependencies.ts`, `app/toy-catalog-dependencies.ts`
- Modify: `server/package.json` scripts
- Test: `tests/toy-catalog-api.test.ts`, `tests/toy-listing-review-fixes.test.ts`, `tests/uc03-integration.test.ts` → renamed `tests/identity-verification-integration.test.ts`, `tests/uc03-models.test.ts` → `tests/identity-verification-models.test.ts`, `tests/health.test.ts`

**Interfaces:**
- Consumes: `createToyCatalogPorts()`, `createToyListingPorts()` (Task 5).
- Produces:
  - `integrations/cloudinary/default-storages.ts`: `createDefaultAvatarStorage(): UserAvatarStorage`, `createDefaultIdentityStorage(): IdentityImageStorage`, `createDefaultToyImageStorage(): ToyImageStorage` — bodies moved unchanged from the dependency files.
  - `container.ts`: `ContainerOverrides` and `Container` exactly as in spec §5; `createContainer(overrides: ContainerOverrides = {}): Container`. A service override wins over port overrides for that service.
  - `routes/index.ts`: `createApiRouter(container: Container): Router`, mounting `/toys` with `createToyListingRouter(container.toyListingService)` before `createToyCatalogRouter(container.toyCatalogService)`, `/users` and `/identity-verifications` behind `authenticate`. No module-level `apiRouter` export.
  - `app.ts`: `createApp(overrides?: ContainerOverrides): express.Express` — same global middleware as `create-app.ts`, then `app.use('/api/v1', createApiRouter(createContainer(overrides)))`, `notFoundHandler`, `errorHandler`.
  - `server.ts`: unchanged logic, imports `./app.js`, `./config/database.js`, `./sockets/socket.js`.
  - `package.json`: `"dev": "tsx watch src/server.ts"`, `"start": "node dist/server.js"`.

- [ ] **Step 1: Retarget tests to the new API (they fail first)**

- `health.test.ts`: import `createApp` from `../src/app.js`.
- `toy-catalog-api.test.ts` mount-order block: `createApp({ toyCatalogReadPort: fakeReadPort, toyCatalogRepository: createFakeRepository([makeToy()]), toyCatalogPorts: noopPorts })`. The showcase `setup()` builds `new ToyCatalogService(fakeReadPort, repo, ports)` and mounts `createToyCatalogRouter(service)`.
- `toy-listing-review-fixes.test.ts`: the missing-credentials test calls `createDefaultToyImageStorage()` and keeps every assertion on `upload`/`delete` (`AppError`, 500, `CLOUDINARY_NOT_CONFIGURED`). Replace `allows injecting custom toyListingDependencies into createApiRouter` with `createApp accepts a toyListingService override`: stub service whose `listMine` resolves to a fixed value, call `GET /api/v1/toys/mine` with `Authorization: Bearer ${jwt.sign({ userId, role: 'USER' }, env.jwtAccessSecret, { expiresIn: '1h' })}`, and assert 200 and that the stub was called. Read `ToyListingController.listMine` for the exact response shape to assert.
- `git mv tests/uc03-integration.test.ts tests/identity-verification-integration.test.ts`; its setup becomes `app = createApp({ usersService, identityVerificationService, avatarStorage: mockAvatarStorage, identityImageStorage: mockIdentityStorage, identityVerificationEvents: mockEvents, toyListingPorts: stubPorts, toyImageStorage: stubStorage })`, dropping the manual `express()` + `errorHandler` wiring. Assertions unchanged.
- `git mv tests/uc03-models.test.ts tests/identity-verification-models.test.ts`.

Run `npm test` → FAIL (modules `src/app.js`, `default-storages.js` not found).

- [ ] **Step 2: Create `default-storages.ts`, `container.ts`; move router, create-app, server; delete the three dependency files; update `package.json`**

- [ ] **Step 3: Verify**

`npm run typecheck` → 0; `npm test` → baseline + 2, `Test Files 13 passed (13)`; `npm run lint` → 0.

- [ ] **Step 4: Commit (user runs)**

```bash
git add -A server/src server/tests server/package.json
git commit -m "refactor(server): add container and createApp composition root"
```

---

### Task 7: Enforce layer boundaries and remove legacy folders

**Files:**
- Modify: `server/eslint.config.mjs`
- Delete: `server/src/app/`, `server/src/features/`, `server/src/shared/`, `server/src/infrastructure/` (all READMEs were consolidated in Task 4)

- [ ] **Step 1: Add `no-restricted-imports` blocks**

One config object per layer, using `patterns: [{ group: [...], message }]`:
- `files: ['src/services/**']` → forbid `**/integrations/**`, `**/controllers/**`, `**/routes/**`.
- `files: ['src/controllers/**']` → forbid `**/models/**`, `**/repositories/**`, `**/integrations/**`.
- `files: ['src/routes/**']` → forbid `**/models/**`, `**/repositories/**`.
- `files: ['src/models/**']` → forbid `**/services/**`, `**/controllers/**`, `**/routes/**`, `**/repositories/**`, `**/integrations/**`, `**/middlewares/**`.

- [ ] **Step 2: Prove the rule fires**

Temporarily add `import '../integrations/email/mailer.js';` to `src/services/user.service.ts`; `npm run lint` → error from `no-restricted-imports`. Remove the line; `npm run lint` → 0. If existing code violates a rule (e.g. `auth.controller.ts` constructing `AuthService` is fine; a controller importing a model is not), move that code into the service rather than loosening the rule.

- [ ] **Step 3: Remove emptied legacy folders and verify**

Delete the four legacy folders (they must be empty; anything left means a move was missed). Then:
- `grep -rnE "features/|shared/|infrastructure/|src/app/" server/src server/tests` → no output.
- `npm run typecheck` → 0; `npm test` → baseline + 2; `npm run lint` → 0.
- `npm run build` → 0; then `node --env-file=.env.example dist/server.js` → either "ToyFlow backend is listening…" or a MongoDB connection error, but never `ERR_MODULE_NOT_FOUND`. Stop it with Ctrl+C.

- [ ] **Step 4: Commit (user runs)**

```bash
git add -A server/src server/eslint.config.mjs
git commit -m "chore(server): enforce MVC layer boundaries and remove legacy folders"
```

---

### Task 8: Documentation

**Files:**
- Modify: `server/docs/backend-architecture.md`, `server/README.md`

- [ ] **Step 1: Rewrite `server/docs/backend-architecture.md`**

Keep "Source hierarchy", "Workflow mapping", "Scope guardrails", "First implementation order". Replace "Dependency direction" with the folder tree and dependency diagram from spec §4–§5 and the four ESLint rules. Note that `container.ts` is the only place that wires integrations into services, and how to add a new module (model → repository/ports → service → controller → routes → container → `routes/index.ts`).

- [ ] **Step 2: Update `server/README.md`**

Folder overview matching the new tree; `npm run dev` now starts `src/server.ts`; mention `GET /toys/showcase`.

- [ ] **Step 3: Verify**

`grep -rnE "features/|shared/|infrastructure/" server/docs server/README.md` → only historical mentions you intentionally kept (none expected). `npm run lint` → 0.

- [ ] **Step 4: Commit (user runs)**

```bash
git add server/docs/backend-architecture.md server/README.md
git commit -m "docs(server): document MVC structure"
```

---

## Final verification (after Task 8)

- `npm run typecheck`, `npm test` (baseline + 2, 13 files), `npm run lint`, `npm run build` all exit 0 in `server/`.
- `npm run lint && npm run build` exit 0 in `frontend/`.
- `git ls-files | grep '^Frontend/'` → empty.
- `git status` shows nothing staged under `docs/superpowers/`.
