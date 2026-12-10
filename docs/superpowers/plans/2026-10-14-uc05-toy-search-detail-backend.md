# UC05 Toy Search and Detail Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add public backend APIs for toy discovery, listing details, and rental availability, using MongoDB Atlas Search for combined keyword/filter/geospatial queries.

**Architecture:** Keep request validation and DTO mapping in the toy catalog feature; isolate MongoDB aggregation and cross-feature reads behind an app-wired repository. Version the Atlas Search index definition with deployment instructions. UC05 depends on UC04's listing schema and UC13's sold-listing state integration.

**Tech Stack:** Node.js 20+, TypeScript, Express 5, Mongoose 8, MongoDB Atlas Search.

**Spec:** `docs/superpowers/specs/2026-10-14-uc05-toy-search-detail-design.md`

## Global Constraints

- Public listing search/detail returns active listings only; missing, hidden, pending, or sold listings return `404` from detail endpoints.
- Use Atlas Search compound query for keyword, exact filters, numeric ranges, and geospatial area; do not fall back to collection scans if Atlas Search is unavailable.
- Search supports `q`, `type`, `ageMin`, `ageMax`, `categoryId`, `minPrice`, `maxPrice`, `lat`, `lng`, `radiusKm`, `page`, `limit`, and `sort`.
- Coordinates are supplied together; area search requires `radiusKm` in `(0, 100]`.
- Age ranges match by overlap. `priceOrRate` means sell price for sell listings and daily rate for rental listings.
- Pagination defaults to page 1 and limit 20; limit cannot exceed 100. Default sort is relevance with `q`, otherwise newest.
- `distance` sort requires coordinates; explicit sorts are `newest`, `price_asc`, `price_desc`, and `distance`.
- Empty search results include suggestions derived only from filters supplied; suggestions do not trigger additional exploratory searches.
- Owner detail exposes only id and display name; never return email, phone, password hash, or account state.
- Availability takes required UTC date-only `from`/`to`, both future and at most 180 days apart, with inclusive endpoints.
- Rental orders hold dates unless status is `completed`, `rejected`, `cancelled`, or `expired`, case-insensitively; include `disputing` as occupied.
- Apply completed-purchase sold exclusion before result count and pagination.
- Do not add or run tests under the current instruction; use typecheck/build and focused code review for implementation verification.

## Review Focus

- Supplying only one of latitude/longitude, omitting radius for area search, or using radius outside `(0, 100]` returns `400`.
- A listing with age range `[3, 8]` matches requested ages `[4, 5]`, while a disjoint range does not.
- Search and detail responses exclude non-active listings and completed purchases without leaking owner contact or order data.
- Same-day/adjacent availability boundaries follow inclusive UTC date semantics; only overlapping periods within the requested 180-day window are returned.
- Atlas Search count and page contents reflect sold-listing exclusion and remain deterministic under each supported sort.

---

### Prerequisite: UC04 listing schema and UC13 sold transition

The current Toy model has no images or age range and no UC04 API yet. Implement/merge UC04 first, including active listing status, `images`, `ageRange`, and GeoJSON location. UC13 must mark a sell listing sold when its purchase completes, or expose completed purchase ids through the repository so UC05 can exclude those listings. This prerequisite is not implemented by the UC05 tasks below.

### Task 1: Define public catalog query and response contracts

**Files:**
- Create: `server/src/features/toys/toy-catalog.schemas.ts`
- Create: `server/src/features/toys/toy-catalog.ports.ts`

**Interfaces:**
- `ToySearchQuery = { q?: string; type?: 'rent' | 'sell'; ageMin?: number; ageMax?: number; categoryId?: string; minPrice?: number; maxPrice?: number; lat?: number; lng?: number; radiusKm?: number; page: number; limit: number; sort: 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'distance' }`.
- `ToySearchResult = { items: ToyCardDto[]; total: number; page: number; limit: number; suggestions: SearchSuggestion[] }`.
- `ToyCatalogReadPort.search(query: ToySearchQuery): Promise<{ items: ToyDocument[]; total: number }>`.
- `ToyCatalogReadPort.findActiveDetail(toyId: string): Promise<ToyDetailDocument | null>`.
- `ToyCatalogReadPort.findAvailability(toyId: string, from: Date, toInclusive: Date): Promise<Array<{ startDate: Date; endDate: Date }>>`.

- [ ] Define `ToyCardDto` with id, title, first image, listing type, `priceOrRate`, `depositPrice` for rent, category summary, age range, and location summary.
- [ ] Define `ToyDetailDto` with all public listing images/details and `owner: { id: string; displayName: string }`.
- [ ] Define `SearchSuggestion` with `filter` and `action` enum values: keyword/remove, category/remove, type/remove, ageRange/widen, priceRange/widen, area/increaseRadius.
- [ ] Validate all query values, paired lat/lng, required radius with coordinates, radius `(0, 100]`, ObjectId category, age and price range order, page >= 1, limit 1..100, and sort compatibility.
- [ ] Require coordinates for `distance` sort; apply `relevance` as default only when q is present and `newest` otherwise.
- [ ] Validate availability dates in UTC, require both to be future date-only values, require `to >= from`, and cap the inclusive window at 180 days.

### Task 2: Add Atlas Search index artifact and deployment guide

**Files:**
- Create: `server/infra/atlas-search/toys-search-index.json`
- Create: `server/infra/atlas-search/README.md`

- [ ] Define Search mappings for title and description text; listingType and status tokens; categoryId ObjectId; numeric `ageRange.minAge`, `ageRange.maxAge`, and `priceOrRate`; and GeoJSON `location`.
- [ ] Name the index `toys_search` and use that exact name in the repository adapter.
- [ ] Document how to create/update the index in the target Atlas cluster and what fields must exist after UC04.
- [ ] Document that local MongoDB without Atlas Search cannot serve this endpoint and that the API returns the standard internal error rather than scanning all toys.

### Task 3: Implement Atlas Search repository and catalog service

**Files:**
- Create: `server/src/infrastructure/mongodb/atlas-toy-catalog.repository.ts`
- Create: `server/src/features/toys/toy-catalog.service.ts`
- Create: `server/src/app/toy-catalog-dependencies.ts`

**Interfaces:**
- `ToyCatalogService(readPort: ToyCatalogReadPort)`.
- `ToyCatalogService.search(query: ToySearchQuery): Promise<ToySearchResult>`.
- `ToyCatalogService.getDetail(toyId: string): Promise<ToyDetailDto>`.
- `ToyCatalogService.getAvailability(toyId: string, from: Date, to: Date): Promise<{ periods: Array<{ startDate: string; endDate: string }> }>`.
- Repository methods implement the `ToyCatalogReadPort` contract from Task 1.

- [ ] Build one Atlas `$search` compound query with `must` text over title/description and `filter` clauses for active status, optional type/category, age overlap, price range, and optional `geoWithin` radius.
- [ ] For `distance` sort, add Atlas Search `near` scoring from the same GeoJSON origin and preserve the radius constraint; expose nearest-first order.
- [ ] Use Atlas Search score for relevance; apply explicit indexed sorts for newest/price and stable `_id` tie-breaks.
- [ ] Exclude completed purchase listings before counting or paginating. Use a repository aggregation join against the purchase-order collection; obtain collection identifiers from the Mongoose model instead of hard-coding a feature import.
- [ ] Compute `total` and page items after sold exclusion, then map repository docs to card DTOs.
- [ ] Generate suggestions only from applied filters: remove keyword/category/type, widen age/price, or increase radius. Return `[]` whenever results exist.
- [ ] `getDetail` resolves active listing, category, and a projected owner (`_id`, `fullName`) only; return `404` for non-active/missing/sold.
- [ ] `getAvailability` returns `[]` for active sell listings; for rent, query overlapping rental periods whose normalized status is not terminal, project only dates, and return no order/user ids.
- [ ] Keep repository/model cross-feature access in app-wired infrastructure adapters.

### Task 4: Add public catalog HTTP routes

**Files:**
- Create: `server/src/features/toys/toy-catalog.controller.ts`
- Create: `server/src/features/toys/toy-catalog.routes.ts`

**Interfaces:**
- `GET /toys` parses `ToySearchQuery` and responds with `ToySearchResult`.
- `GET /toys/:toyId` responds with `ToyDetailDto`.
- `GET /toys/:toyId/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` responds with `{ periods }`.
- Routes are public and do not require `request.auth`.

- [ ] Delegate route handlers to `ToyCatalogService`; use the existing `AppError` and error-handler JSON shape.
- [ ] Return `200` for successful search, detail, and availability requests.
- [ ] Map query/id validation errors to `400`, non-active/missing listing to `404`, and Atlas/database failure to the standard `500` response.
- [ ] Ensure serialization never includes owner email/phone, credentials, or order identity.

### Task 5: Wire catalog dependencies and verify the build

**Files:**
- Modify: `server/src/app/router.ts`
- Modify: `server/src/features/toys/README.md`

- [ ] Construct the catalog repository/service in the composition root and mount `toyCatalogRouter` at `/api/v1`.
- [ ] Document the three public endpoints, supported filters/sorts, response shape, and prerequisite Atlas Search index deployment.
- [ ] Run `npm run typecheck` and `npm run build` in `server`; review the final diff against the UC05 spec. Do not add or run tests unless requested.

## Scope self-review

- Keyword/type/age/category/price/area filters: Tasks 1–3.
- Sorting, page metadata, and empty-result suggestions: Tasks 1 and 3.
- Public detail, safe owner fields, images and prices: Tasks 1, 3, and 4.
- Rental availability calendar: Tasks 1, 3, and 4.
- Atlas index and deployment: Task 2.
- Sold listing exclusion and correct total/page behavior: Task 3.
- Public routes and error behavior: Tasks 4 and 5.

