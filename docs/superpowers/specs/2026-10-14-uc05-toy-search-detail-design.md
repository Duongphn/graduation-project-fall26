# UC05 Toy Search and Detail Backend Design

## Goal

Implement public backend APIs for searching active toy listings and loading listing detail and rental availability. Search supports keyword, listing type, suitable age, category, price range, and a radius around supplied coordinates; results are sorted and paginated, with filter-relaxation suggestions when no listings match.

## Current repository context

- The Express API is a TypeScript feature-based scaffold; the API router currently mounts only health routes.
- The existing Toy model contains title/description text and GeoJSON coordinates, with MongoDB text and `2dsphere` indexes. The UC04 plan adds image and age-range fields; UC05 depends on that schema and Cloudinary image metadata.
- The existing Category model has name, slug, and active/hidden status.
- Rental orders contain a toy id, date period, and status. Purchase orders contain a toy id and status.
- The User model contains `fullName` but does not define public avatar or review summary fields.
- The repository has no toy catalog routes or search-index deployment artifact.

## Scope

### Included

- Public search over active listings with keyword, type, age-range, category, price, and radius filters.
- Stable sorting and page-based pagination with total result metadata.
- Actionable suggestions when the result set is empty.
- Public listing detail with images, type-specific price, category, age range, condition, and safe owner summary.
- Rental availability periods queried for a bounded future date window.
- Atlas Search index definition checked into the repository and documented deployment requirements.

### Excluded

- Listing create/edit/moderation, ordering, payment, reviews, favorites, and frontend work.
- Address geocoding or mapping textual district/province names to coordinates.
- Exposing owner contact information or adding owner profile fields not present in the current model.
- External search services or a separate search database.

## Search approach

Use MongoDB Atlas Search via a compound `$search` query to combine keyword matching, exact filters, numeric ranges, and geospatial radius. The existing `$text` index cannot be combined with `$near` in a single query; Atlas Search compound queries provide text and `geoWithin` operators together. The `toys` Search index definition is versioned as a JSON artifact and must be deployed to Atlas; Mongoose schema indexes alone do not create Atlas Search indexes. See [MongoDB `$text` restrictions](https://www.mongodb.com/docs/manual/reference/operator/query/text/), [Atlas Search compound](https://www.mongodb.com/docs/search/query/operators-collectors/compound/), and [Atlas Search geoWithin](https://www.mongodb.com/docs/search/query/operators-collectors/geowithin/).

Search filters operate on:

- `status`: active only.
- `listingType`: rent or sell when specified.
- `ageRange`: a requested `[ageMin, ageMax]` matches a listing when the ranges overlap.
- `categoryId`: exact category id.
- `priceOrRate`: numeric lower/upper bounds. For rent this is the daily rental price; for sell it is the selling price. Clients can use `type` to keep units consistent.
- `location`: radius in kilometers around a required latitude/longitude pair when area filtering is requested.

If either coordinate is supplied, both coordinates and `radiusKm` are required. Radius must be greater than 0 and at most 100 km.

Keyword search matches title and description. When a keyword is present, the default sort is relevance; otherwise the default is newest. Supported explicit sorts are `newest`, `price_asc`, `price_desc`, and `distance` (requires coordinates). Distance sorting uses Atlas Search's geospatial `near` score, constrained by the selected radius. All sorts include a stable createdAt/id tie-breaker. Invalid sort/filter values return a validation error. Pagination defaults to page 1 and 20 results, capped at 100 per page.

The search response contains items, total, page, limit, and `suggestions`. If there are no results, suggestions are generated from filters actually supplied (remove keyword/category/type, widen age/price range, or increase radius); generating suggestions does not require speculative extra searches.

Only active listings are public. Listings sold through a completed purchase must not be returned as available. The repository adapter must apply the UC04/UC13 sold-listing rule before total calculation and pagination so result totals and pages remain consistent.

## Detail and owner information

`GET /api/v1/toys/:toyId` returns only an active listing. It includes image URLs, listing type, type-specific price and deposit, age range, condition, category summary, and a safe owner summary containing id and display name (`fullName`). It must not expose email, phone, password hash, or private account state. If the listing is missing or not active, return `404`.

## Rental availability

`GET /api/v1/toys/:toyId/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` returns date periods occupied by rental orders, with no order or renter identifiers. Both dates are required, use UTC date-only semantics, must be in the future, and may span at most 180 days. The start and end dates are inclusive. Return an empty list for a sell listing.

An order occupies calendar dates while its status is not one of `completed`, `rejected`, `cancelled`, or `expired`, compared case-insensitively. This includes `pending`, `accepted`, `paid`, `shipping`, `in_use`, `returning`, and `disputing`. Only periods overlapping the requested window are returned.

## Feature boundaries

- `toy-catalog` (or the existing `toys` feature, following the implementation state of UC04): query validation, search service, detail DTO mapping, availability response mapping, routes, and controllers.
- `infrastructure`: Atlas Search index definition/deployment guidance and repository adapters that query Toy, Category, User, RentalOrder, and PurchaseOrder data.
- `app`: mount the public catalog routes and wire read-only dependencies.
- `shared`: reuse the existing `AppError`/error response convention; UC05 endpoints do not require an authenticated actor.

Cross-feature model reads are wired in the composition root rather than imported directly by one feature.

## Error and privacy behavior

- Malformed ids, mismatched latitude/longitude, radius without coordinates, radius outside `(0, 100]` km, invalid ranges, unsupported sorts, or page bounds outside the API limits return `400`.
- A detail/availability request for an unknown, hidden, pending, or sold listing returns `404`.
- If an active rental listing has no matching reservations, availability is an empty period list.
- Owner contact details and order identities are never included in public responses.
- Atlas Search misconfiguration or database failure uses the standard internal error response and does not fall back to an unbounded collection scan.

## Implementation dependency

UC05 depends on UC04 listing fields and statuses (including images, age range, and location). Implement or merge the UC04 backend plan first, then confirm the actual Toy schema and order status casing before implementing the UC05 adapters and Search index mapping.
