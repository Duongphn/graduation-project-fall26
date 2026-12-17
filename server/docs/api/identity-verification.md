# Identity Verification Feature (UC03)

Manages citizen identity verification submissions, status tracking, and Admin review workflows.

## API Endpoints (`/api/v1/identity-verifications`)

### User Endpoints
- `POST /`: Submit identity verification dossier with multipart images (`frontImage`, `backImage`, `selfie`), VN mobile phone, and 9/12-digit CCCD/CMND.
  - Limits: 5 MB per file, raster image signatures only (JPEG, PNG, WebP). SVG and MIME mismatches are rejected.
  - Concurrency: At most one pending submission per user enforced via database partial unique index.
  - Resubmission: Historical rejected submissions are retained; verified accounts cannot submit.
- `GET /my-latest`: Retrieve user's latest verification status, timestamps, and rejection reason (if rejected). Short-lived links to the three photos only while the request is pending; none once it is decided. Never the stored asset ids.

### Admin Endpoints
Admin review is only at `/api/v1/admin/identity-verifications` (queue, counts, detail, `POST /:id/approve`, `POST /:id/reject`; see `src/routes/identity-review.routes.ts`). Every decision and every hand-out of photo links writes an `audit_logs` row. The older unaudited routes `GET /`, `GET /:id` and `PATCH /:id/review` under `/api/v1/identity-verifications` were removed (DEF-IT-18) and answer 404.

## Private Asset Delivery
- All identity documents (CCCD front, back, selfie) are stored with Cloudinary's `type: 'authenticated'` mode in folder `toyflow/identity`.
- Standard public URLs are never stored or exposed.
- Admin access generates expiring signed delivery URLs (default 1 hour expiry) via `IdentityImageStorage.getAuthorizedDelivery()`.
