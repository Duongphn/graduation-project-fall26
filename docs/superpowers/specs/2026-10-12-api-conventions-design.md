# ToyFlow API Conventions Specification & Developer Guide

**Date:** 2026-10-12  
**Status:** Draft / Pending Review  
**Target Project:** `toyflow-backend` (Express 5 + TypeScript + Mongoose)

---

## 1. Intent and Why

As ToyFlow expands across core features (Auth, Toy Catalog, Rental Orders, Resale Orders, Donations, Disputes), both frontend and backend teams require predictable, robust, and strongly-typed API interactions.

Without unified conventions:
- Frontend consumers must handle disparate response shapes and varied error payloads.
- Validation logic leaks inconsistently across route handlers.
- Pagination formats vary between endpoints, causing UI bugs in tables and infinite lists.
- API documentation drifts out of sync with real backend implementations.

This design establishes a uniform contract for **success envelopes**, **error & validation structures**, **pagination standards**, and **OpenAPI/Swagger documentation** driven by runtime schemas.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Standardized Response Envelope:** Every JSON response follows a predictable schema (`{ success: true, data: ... }`).
- **Unified Error Handling:** Integrate seamlessly with existing `AppError` and `errorHandler`, returning `{ success: false, error: { code, message, details? } }`.
- **Structured Validation Errors:** Input validation errors (400 Bad Request / 422 Unprocessable Content) consistently pinpoint erroneous fields and user-friendly error messages.
- **Consistent Pagination:** Standard query params (`page`, `limit`) and predictable pagination metadata (`page`, `limit`, `totalItems`, `totalPages`, `hasNextPage`, `hasPrevPage`).
- **Single Source of Truth for Docs & Types:** Leverage Zod schemas to validate requests at runtime, infer TypeScript types, and automatically generate OpenAPI 3.0+ documentation served at `/api/docs`.

### Non-Goals
- Re-architecting database schemas or domain entities for Toy Catalog or Orders.
- Implementing complex GraphQL or RPC protocols; this strictly standardizes RESTful HTTP endpoints.
- External payment gateway webhook formats that require raw body or third-party proprietary signatures (which may bypass standard success envelope conventions).

### Anti-Goals
- **Hidden / Leaked Internal Stack Traces in Production:** Internal errors (`500`) must never expose stack traces, database credentials, or MongoDB driver internals to the client.
- **Divergent API Documentation:** Hand-written Swagger YAML or outdated JSDoc comments that drift apart from actual validation code.

---

## 3. Constraints

- **Runtime:** Node.js >= 20, Express 5.x (`"express": "^5.1.0"`).
- **Language & Tooling:** TypeScript (ES Modules, `"type": "module"`, Strict Mode).
- **Existing Error Architecture:** Must preserve and extend `src/shared/errors/app-error.ts` and `src/shared/middleware/error-handler.ts`.
- **Existing Architecture Direction:** Must respect `server/docs/backend-architecture.md` (`config/shared/infrastructure -> features -> app`). Shared helpers belong in `src/shared/`.

---

## 4. Architectural Decisions & Conventions

### 4.1 Success Response Convention

All successful responses return HTTP status `200` (or `201` for creation) with the envelope:

```typescript
export interface ApiResponse<T> {
  success: true;
  data: T;
  message?: string;
}
```

#### Examples:
**Single Resource (GET /api/v1/toys/:id):**
```json
{
  "success": true,
  "data": {
    "id": "67098e1b34e12c001a123456",
    "name": "LEGO Technic Mars Rover",
    "status": "AVAILABLE",
    "rentalPricePerDay": 25000,
    "createdAt": "2026-10-12T08:00:00.000Z"
  }
}
```

**Resource Created (POST /api/v1/toys):**
```json
{
  "success": true,
  "data": {
    "id": "67098e1b34e12c001a123456"
  },
  "message": "Toy listed successfully."
}
```

**Action Without Content (or 204 No Content where appropriate, or standard response):**
```json
{
  "success": true,
  "data": null,
  "message": "Password reset email sent."
}
```

---

### 4.2 Error & Validation Response Convention

All error responses return an appropriate HTTP status code (`400`, `401`, `403`, `404`, `409`, `422`, `500`) with the envelope:

```typescript
export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ValidationErrorDetail {
  field: string;
  message: string;
}
```

#### Examples:

**Validation Failure (HTTP 400 or 422):**
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request input.",
    "details": [
      {
        "field": "price",
        "message": "Price must be a positive number."
      },
      {
        "field": "category",
        "message": "Category is required."
      }
    ]
  }
}
```

**Business Logic Error (HTTP 409 Conflict):**
```json
{
  "success": false,
  "error": {
    "code": "RENTAL_OVERLAPPING",
    "message": "The selected toy is already reserved for the chosen dates."
  }
}
```

**Internal Server Error (HTTP 500):**
```json
{
  "success": false,
  "error": {
    "code": "INTERNAL_SERVER_ERROR",
    "message": "An unexpected error occurred."
  }
}
```

---

### 4.3 Pagination Convention

#### Request Parameters
Endpoints supporting pagination accept standard query parameters:
- `page`: Positive integer (1-indexed, default: `1`).
- `limit`: Number of items per page (default: `10`, maximum: `100`).
- `sortBy` (optional): Field name to sort by (e.g., `createdAt`).
- `sortOrder` (optional): `asc` or `desc` (default: `desc`).

#### Response Structure
```typescript
export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedApiResponse<T> {
  success: true;
  data: T[];
  pagination: PaginationMeta;
}
```

#### Example (GET /api/v1/toys?page=1&limit=2):
```json
{
  "success": true,
  "data": [
    {
      "id": "67098e1b34e12c001a123456",
      "name": "LEGO Technic Mars Rover",
      "price": 25000
    },
    {
      "id": "67098e1b34e12c001a123457",
      "name": "Monopoly Classic",
      "price": 15000
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 2,
    "totalItems": 15,
    "totalPages": 8,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

---

### 4.4 Request Validation & OpenAPI/Swagger Integration

To ensure runtime safety without documentation drift:
1. **Validation Engine:** `zod` for schemas validating `body`, `query`, and `params`.
2. **OpenAPI Generator:** `@asteasolutions/zod-to-openapi` registers Zod schemas and endpoint route specifications to produce an OpenAPI 3.0.0 / 3.1.0 document.
3. **Swagger UI:** `swagger-ui-express` exposes the interactive UI at `/api/docs` and raw JSON spec at `/api/docs/json`.

#### Developer Workflow in Features:
```typescript
// 1. Define schema with Zod & OpenAPI metadata
export const CreateToySchema = z.object({
  name: z.string().min(3).openapi({ example: 'LEGO Space Shuttle' }),
  price: z.number().positive().openapi({ example: 50000 })
});

// 2. Validate in route handler via middleware
toyRouter.post('/', validateRequest({ body: CreateToySchema }), handleCreateToy);

// 3. Register route in OpenAPI registry for Swagger UI
registry.registerPath({
  method: 'post',
  path: '/api/v1/toys',
  summary: 'Create a new toy listing',
  request: { body: { content: { 'application/json': { schema: CreateToySchema } } } },
  responses: { 201: { description: 'Created', content: { 'application/json': { schema: ToyResponseSchema } } } }
});
```

---

## 5. Left to the Builder

The builder (developer implementing this foundation) is empowered to decide:
1. **Helper Utility Implementation:** Specific utility functions in `src/shared/utils/response.ts` (e.g. `sendSuccess(res, data, status?)`, `sendPaginated(res, data, pagination)`).
2. **Middleware Implementation:** Exact implementation details for `validateRequest(schema)` middleware in `src/shared/middleware/validate.ts`.
3. **OpenAPI Registry Wiring:** How the registry is structured under `src/shared/docs/` or `src/infrastructure/docs/` and mounted onto Express in `src/app/create-app.ts`.
4. **Environment Controls:** Whether `/api/docs` is exposed in all environments or toggled via `NODE_ENV`.
