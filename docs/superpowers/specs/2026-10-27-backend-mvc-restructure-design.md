# Backend MVC Restructure Design

**Date:** 2026-10-27
**Status:** Awaiting user review
**Scope:** `server/` structure, plus renaming the `Frontend/` folder to `frontend/`
**Project:** ToyFlow

## 1. Purpose

Reorganize the backend from its feature-based layout (`app/`, `features/`, `shared/`, `infrastructure/`) into the conventional layered MVC layout common in Node.js/Express projects (`routes/`, `controllers/`, `services/`, `models/`, `middlewares/`…). The goal is a structure that is consistent, easy to present and easy for every team member to navigate.

The restructure must not change runtime behavior: same endpoints, same response envelopes, same error payloads, same tests passing. The single exception is the home showcase moving to `GET /toys/showcase` (D3), which is required to repair the broken merge.

## 2. Current problems

1. The branch does not compile. A previous merge interleaved two toy-catalog features from different branches inside `src/app/router.ts`, `src/app/toy-catalog-dependencies.ts`, `src/features/toys/toy-catalog.controller.ts`, `src/features/toys/toy-catalog.service.ts`, `src/features/toys/toy-catalog.routes.ts` and `tests/toy-catalog-api.test.ts`; `src/features/users/users.model.ts` contains two interleaved versions. `tsc` fails and 8 of 11 test files fail to import. The two toy-catalog features are not alternatives; the frontend uses both:
   - **Search/detail** (`feature/toy-search-detail`, Atlas Search via `AtlasToyCatalogRepository` / `ToyCatalogReadPort`): `GET /toys` with `q, type, ageMin, ageMax, minPrice, maxPrice, lat, lng, radiusKm, sort=relevance|newest|price_asc|price_desc|distance`, `GET /toys/:toyId`, `GET /toys/:toyId/availability`. Used by `frontend/src/features/toy-catalog/toy-catalog-api.ts`.
   - **Home showcase** (`feat(home)`, plain Mongo via `MongoToyCatalogRepository` + `ToyCatalogPorts`): `GET /toys` with `listingType, sort=popular|newest, page, limit`. Used by `frontend/src/features/home/home-api.ts`.

   Both claim `GET /toys`.
2. Mixed naming: `snake_case` feature folders (`identity_verifications`, `order_status_history`) containing `kebab-case` files; `features/README.md` prescribes yet another set of module names.
3. `features/order_status_history/` holds an empty `order-status-history.model.ts` and a CommonJS (`require`) `order_status_history.model.ts` inside an ESM + TypeScript project.
4. Cross-feature imports (`auth` → `users`, `otp_requests`, `refresh_tokens`; `users` → `identity_verifications`) violate the rule stated in `server/docs/backend-architecture.md`, and nothing enforces it.
5. Composition files are named inconsistently (`uc03-dependencies.ts` next to `toy-listing-dependencies.ts`).
6. Git tracks the frontend as `Frontend/` while the working tree shows `frontend/` (`core.ignorecase=true`); CI on Linux uses `Frontend`.

## 3. Decisions

| # | Decision |
|---|----------|
| D1 | Adopt a layered MVC layout under `server/src/`. |
| D2 | Keep dependency injection. Ports move to `interfaces/`, external adapters to `integrations/`, and all wiring to a single `container.ts`. |
| D3 | Fix the broken merge first as a separate step, keeping **both** toy-catalog features in one `ToyCatalogService`. Search, detail and availability keep `GET /toys`, `GET /toys/:toyId`, `GET /toys/:toyId/availability`. The home showcase moves to `GET /toys/showcase` (same query params and response), and `frontend/src/features/home/home-api.ts` changes its URL accordingly. The toy-listing router is mounted before the catalog router so `GET /toys/mine` is not captured by `GET /toys/:toyId`. `users.model.ts` keeps the union of both versions' schema fields, indexes and `IUser` properties. |
| D4 | Rename `Frontend/` to `frontend/` and update CI. |
| D5 | No behavior changes. Response shapes follow `server/docs/api-conventions.md` as today. |

## 4. Target structure

```text
server/src/
  server.ts                 entry: connect DB, listen, attach Socket.IO   (was app/server.ts)
  app.ts                    createApp(overrides?): Express app             (was app/create-app.ts)
  container.ts              createContainer(overrides?): wiring            (replaces app/*-dependencies.ts)
  config/
    env.ts
    database.ts             (was infrastructure/database/mongoose.ts)
  routes/
    index.ts                createApiRouter(container)                     (was app/router.ts)
    health.routes.ts
    auth.routes.ts
    category.routes.ts
    user.routes.ts
    identity-verification.routes.ts
    toy-catalog.routes.ts
    toy-listing.routes.ts
  controllers/
    auth.controller.ts
    category.controller.ts  split out of the inline handler in categories.routes.ts
    user.controller.ts
    identity-verification.controller.ts
    toy-catalog.controller.ts
    toy-listing.controller.ts
  services/
    auth.service.ts
    category.service.ts
    user.service.ts
    identity-verification.service.ts
    toy-catalog.service.ts
    toy-listing.service.ts
  repositories/
    toy-catalog.repository.ts          MongoToyCatalogRepository (home showcase)
    atlas-toy-catalog.repository.ts    AtlasToyCatalogRepository (search/detail/availability; was infrastructure/mongodb/)
  models/                   one file per collection, singular kebab-case
    index.ts                re-exports every model
    ai-request.model.ts  audit-log.model.ts  category.model.ts  conversation.model.ts
    dispute.model.ts  donation-request.model.ts  identity-verification.model.ts
    message.model.ts  notification.model.ts  order-status-history.model.ts
    organization.model.ts  otp-request.model.ts  payment.model.ts
    purchase-order.model.ts  refresh-token.model.ts  rental-order.model.ts
    review.model.ts  system-setting.model.ts  toy.model.ts  user.model.ts
    violation-report.model.ts  voucher.model.ts  wallet.model.ts
    wallet-transaction.model.ts  withdrawal-request.model.ts
  validations/              zod schemas (was *.schemas.ts / *.validation.ts)
    auth.validation.ts
    identity-verification.validation.ts
    toy-catalog.validation.ts
    toy-listing.validation.ts
  middlewares/
    authenticate.ts
    require-actor.ts
    require-admin.ts
    error-handler.ts
    not-found.ts
    upload.middleware.ts    merges identity-verification-upload, user-avatar-upload, toy-image-upload (multer config only)
  interfaces/               ports (was *.ports.ts)
  types/                    shared/contracts/*, auth.types.ts, toy-catalog.types.ts
  constants/                rental-order-status.ts, resale-order-status.ts, donation-status.ts
  integrations/
    cloudinary/             client, image storage, identity storage
    email/mailer.ts
    events/identity-verification-events.ts
  sockets/socket.ts
  utils/
    app-error.ts
    image-validation.ts     validateIdentityImageBuffer, shared by avatar and identity uploads
server/tests/               stays outside src/; files renamed to match new module names
server/docs/
  backend-architecture.md   rewritten for MVC
  models.md                 merges the per-module README files
```

### Removed

- `src/app/`, `src/features/`, `src/shared/`, `src/infrastructure/` once empty.
- `features/order_status_history/order-status-history.model.ts` (empty) and the CommonJS `order_status_history.model.ts`. They are replaced by a TypeScript ESM `models/order-status-history.model.ts` that keeps the same schema fields, indexes and the `'OrderStatusHistory'` model name used by the CommonJS file.
- The per-module `README.md` files, after their content moves into `docs/models.md`.

### Naming

- Files are named `<singular-kebab-name>.<layer>.ts`, for example `user.service.ts` and `identity-verification.controller.ts`.
- Exported identifiers do not change unless a file rename requires it (for example `UsersService` stays `UsersService`). This keeps the diff to moves and import updates.
- Mongoose model names registered with `mongoose.model(...)` do not change, so stored collections are unaffected.

## 5. Wiring and request flow

### Dependency direction

```text
routes → controllers → services → repositories / models
                         ↓
                     interfaces  ← implemented by integrations
container.ts is the only module that imports both services and integrations.
```

Enforced in `eslint.config.mjs` with `no-restricted-imports`:

- `services/**` must not import `integrations/**`, `controllers/**` or `routes/**`.
- `controllers/**` must not import `models/**`, `repositories/**` or `integrations/**`.
- `models/**` must not import any other application layer except `constants/` and `types/`.

### container.ts

```ts
export interface ContainerOverrides {
  avatarStorage?: UserAvatarStorage;
  identityImageStorage?: IdentityImageStorage;
  identityVerificationEvents?: IdentityVerificationEvents;
  toyImageStorage?: ToyImageStorage;
  toyListingPorts?: ToyListingPorts;
  toyCatalogReadPort?: ToyCatalogReadPort;
  toyCatalogRepository?: ToyCatalogRepository;
  toyCatalogPorts?: ToyCatalogPorts;
  // whole-service overrides, used by tests that build services on mock models
  usersService?: UsersService;
  identityVerificationService?: IdentityVerificationService;
  toyListingService?: ToyListingService;
  toyCatalogService?: ToyCatalogService;
}

export interface Container {
  usersService: UsersService;
  identityVerificationService: IdentityVerificationService;
  toyListingService: ToyListingService;
  toyCatalogService: ToyCatalogService;
}

export function createContainer(overrides: ContainerOverrides = {}): Container;
```

It builds the real adapters (Cloudinary, mailer, event emitter, Mongo and Atlas repositories) unless an override is supplied and injects them into services; `routes/index.ts` turns services into routers. The Cloudinary fallback factories (mock storage when credentials are missing, `CLOUDINARY_NOT_CONFIGURED` for toy images) move unchanged to `integrations/cloudinary/default-storages.ts`. The inline Mongoose port implementations in `toy-listing-dependencies.ts` and `toy-catalog-dependencies.ts` move to `repositories/toy-listing.repository.ts` (`createToyListingPorts()`) and `repositories/toy-catalog.repository.ts` (`createToyCatalogPorts()`). Every option currently accepted by `createUC03Dependencies`, `createToyListingDependencies` and `createToyCatalogDependencies` must have an equivalent override.

### routes/index.ts and app.ts

- Each `*.routes.ts` keeps its current factory signature `create<X>Router(service, controller = new <X>Controller(service))`, so existing tests that build a single router keep working; it only maps paths to middleware and controller methods. `auth`, `health` and `category` routers stay module-level `Router` constants as today (auth's controller constructs `AuthService` itself; that is unchanged).
- `routes/**` must not import `models/**` (added to the ESLint rules below).
- `createApiRouter(container)` mounts them with the same paths and middleware as today. Order matters for `/toys`: the toy-listing router (`requireActor` on each route, including `GET /mine`) is mounted before the public catalog router (`GET /`, `GET /showcase`, `GET /:toyId/availability`, `GET /:toyId`), so `/mine` is never read as a `toyId`.
- `createApp(overrides?)` creates the container and API router, then applies the existing global middleware and `notFound` and `errorHandler`.

### Request flow and errors

`route → middlewares (authenticate / require-* / upload / zod validate) → controller → service → repository/model`.

Services throw `AppError`; `middlewares/error-handler.ts` maps errors to responses exactly as it does today.

## 6. Tests

- Tests stay in `server/tests/` (`vitest.config.ts` include pattern unchanged).
- Test setup changes from `createApiRouter({ uc03Dependencies })` / `{ toyListingDependencies }` / `{ toyCatalogDependencies }` to `createApp({ ...overrides })`. Assertions do not change.
- Test files are renamed to match the new module names where they reference old ones (`uc03-integration.test.ts` → `identity-verification-integration.test.ts`, `uc03-models.test.ts` → `identity-verification-models.test.ts`).

## 7. Execution order

Each step is one commit. A step is complete only when `npm run typecheck`, `npm test` and `npm run lint` pass in `server/`. Step 0 is the only step allowed to start from a failing state.

0. Repair the broken merge (D3) on the existing structure, including the `GET /toys/showcase` route and the URL change in `frontend/src/features/home/home-api.ts`. Record the number of passing tests as the baseline.
1. Rename `Frontend/` → `frontend/` via `git mv Frontend frontend-tmp` then `git mv frontend-tmp frontend`; update `working-directory` and `cache-dependency-path` in `.github/workflows/ci.yml`.
2. Move foundations: `config/database.ts`, `utils/`, `types/`, `constants/`, `interfaces/`, `middlewares/`, `integrations/`, `sockets/`.
3. Move and rename models into `models/`, add `models/index.ts`, rewrite `order-status-history.model.ts` in TypeScript ESM.
4. Move layers one at a time with `git mv`: `validations/`, `repositories/`, `services/`, `controllers/`, `routes/`.
5. Add `container.ts` and `app.ts`, move `server.ts` to `src/`, delete `app/*-dependencies.ts`, and update `dev` and `start` scripts in `package.json` (`tsx watch src/server.ts`, `node dist/server.js`).
6. Switch tests to `createApp(overrides)` and rename test files.
7. Add the ESLint `no-restricted-imports` rules and remove the emptied legacy folders.
8. Documentation: rewrite `server/docs/backend-architecture.md`, write `server/docs/models.md`, update `server/README.md`.

## 8. Verification

- Passing test count equals the step 0 baseline.
- `npm run build` succeeds and `node dist/server.js` starts without module-resolution errors (environment from `.env.example`).
- `grep -rE "features/|shared/|infrastructure/|from '\.\./app/" server/src server/tests` returns nothing.
- `git ls-files | grep '^Frontend/'` returns nothing.

## 9. Risks

- **ESM import paths with `.js` suffix:** a missed path breaks at runtime. Typecheck at every step catches it.
- **Ongoing work on other branches:** every open branch that touches `server/` will conflict after this lands. Merge or rebase active branches before starting, or land this immediately after them.
- **Atlas Search dependency (D3):** live `GET /toys` search needs the Atlas Search index in `server/infra/atlas-search/`. Tests use a fake `ToyCatalogReadPort`, so CI does not need Atlas.
- **Showcase URL change (D3):** the frontend home page breaks if `home-api.ts` is not updated in the same step.

## 10. Out of scope

- New features, response-format changes, and endpoint changes other than `GET /toys/showcase` (D3).
- Changes inside `frontend/` other than the folder rename and the `home-api.ts` URL (D3).
- Implementing services for the model-only modules (wallets, payments, disputes…).
