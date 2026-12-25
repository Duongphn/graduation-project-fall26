# Identity Verification Feature (UC03)

Manages citizen identity verification submissions, status tracking, and Admin review workflows.

## API Endpoints (`/api/v1/identity-verifications`)

### User Endpoints
- `POST /`: Submit identity verification dossier with multipart images (`frontImage`, `backImage`, `selfie`), VN mobile phone, and 9/12-digit CCCD/CMND.
  - Limits: 8 MB per file, raster image signatures only (JPEG, PNG, WebP). SVG and MIME mismatches are rejected.
  - Concurrency: At most one pending submission per user enforced via database partial unique index.
  - Resubmission: Historical rejected submissions are retained; verified accounts cannot submit.
- `GET /my-latest`: Retrieve user's latest verification status, timestamps, and rejection reason (if rejected). Links to the three photos (they expire after 10 minutes) only while the request is pending; none once it is decided. Never the stored asset ids.

### Admin Endpoints
Admin review is only at `/api/v1/admin/identity-verifications` (queue, counts, detail, `POST /:id/approve`, `POST /:id/reject`; see `src/routes/identity-review.routes.ts`). Every decision and every hand-out of photo links writes an `audit_logs` row. The older unaudited routes `GET /`, `GET /:id` and `PATCH /:id/review` under `/api/v1/identity-verifications` were removed (DEF-IT-18) and answer 404.

## Private Asset Delivery
- All identity documents (CCCD front, back, selfie) are stored with Cloudinary's `type: 'authenticated'` mode in folder `toyflow/identity`.
- Standard public URLs are never stored or exposed.
- Admin access generates expiring signed delivery URLs (they expire after 10 minutes, `IDENTITY_LINK_TTL_SECONDS`), only while the request is pending, via `IdentityImageStorage.getAuthorizedDelivery()`.
