# UC03 Backend Profile and Identity Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver backend profile management and the full identity submission, review, status, and resubmission lifecycle for UC03.

**Architecture:** Extend the existing `users` and `identity_verifications` feature modules, with image storage and protected delivery behind infrastructure ports. Wire dependencies in the app composition root; keep feature modules independent and use existing response/error conventions.

**Tech Stack:** Node.js 20+, TypeScript, Express 5, Mongoose 8, MongoDB, Multer, Cloudinary, Socket.IO, Vitest, Supertest.

**Spec:** `docs/superpowers/specs/2026-10-15-uc03-profile-identity-verification-backend-design.md`

## Global Constraints

- Backend only; no user or Admin UI.
- Status values are `unverified`, `pending`, `verified`, `rejected` for users and `pending`, `verified`, `rejected` for submissions.
- Identity images accept JPEG, PNG, or WebP, at most 5 MB each; reject SVG and invalid file signatures.
- Public profile responses never contain identity document references or URLs.
- Identity assets must be private and only retrievable by the owner or Admin; do not persist or return public Cloudinary URLs for them.
- Admin review requires Admin authorization; only pending submissions can be reviewed; rejection requires a reason.
- Preserve rejected submissions as history; at most one pending submission per user; verified users cannot resubmit or change legal identity fields.
- Follow `server/docs/backend-architecture.md`: features do not import other features; wire ports in `app`.
- Use existing `{ success, data }` and `{ success: false, error }` response conventions.

## Review Focus

- A MIME type can lie about file contents; verify image signatures and test mismatches.
- Concurrent submissions can bypass a pre-check; test the unique-index conflict path.
- Concurrent Admin decisions can race; test that one decision wins and user/submission states remain aligned.
- Public profile, owner status, and Admin detail have different disclosure rules; test each response boundary.
- Cloudinary upload or database persistence can fail mid-flow; test cleanup and absence of partial pending records.

---

### Task 1: Establish authenticated user and Admin request context

**Files:**
- Create: `server/src/shared/middleware/authenticate.ts`
- Create: `server/src/shared/middleware/require-admin.ts`
- Modify: `server/src/shared/contracts/request-actor.ts`
- Modify: `server/src/app/create-app.ts` or API composition as appropriate
- Test: `server/tests/auth-actor-middleware.test.ts`

**Interfaces:**
- `authenticate` verifies Bearer access tokens with the configured access secret, validates `userId` and role, and sets `req.auth = { userId, actorType }`.
- `requireActor` continues to permit authenticated `USER` actors; `requireAdmin` permits only `ADMIN` actors.

- [ ] **Step 1: Add failing middleware tests** for missing/invalid/expired tokens, USER access, ADMIN access, and USER denial on Admin routes.
- [ ] **Step 2: Run** `cd server; npm test -- auth-actor-middleware.test.ts`; confirm the new middleware cases fail.
- [ ] **Step 3: Implement** Bearer verification and request actor typing. Use the role already included in access JWTs; do not trust a role supplied by request data.
- [ ] **Step 4: Run the focused test** and confirm all middleware cases pass.
- [ ] **Step 5: Commit** as `feat(auth): add request actor and admin authorization middleware`.

### Task 2: Build validated image upload and private delivery ports

**Files:**
- Create: `server/src/infrastructure/cloudinary/cloudinary-identity-storage.ts`
- Create: `server/src/features/identity_verifications/identity-verification.ports.ts`
- Create: `server/src/features/identity_verifications/identity-verification-upload.ts`
- Test: `server/tests/identity-verification-upload.test.ts`

**Interfaces:**
- `StoredIdentityImage = { publicId: string; deliveryType: 'authenticated' }`.
- `IdentityImageStorage.upload(buffer: Buffer, mimeType: string): Promise<StoredIdentityImage>`.
- `IdentityImageStorage.delete(images: StoredIdentityImage[]): Promise<void>`.
- `IdentityImageStorage.getAuthorizedDelivery(publicId: string): Promise<{ url: string; expiresAt: Date }>` after ownership/Admin authorization.

- [ ] **Step 1: Inspect the configured Cloudinary account's supported private delivery mode and record the chosen method in code/config documentation.** Prefer authenticated assets with expiring authorization; if the account cannot support it, use an authenticated backend delivery handler. Do not fall back to public URLs.
- [ ] **Step 2: Add failing upload tests** for valid signatures, false MIME/signature mismatch, SVG, oversize, missing fields, unexpected field names, and Multer errors.
- [ ] **Step 3: Run** `cd server; npm test -- identity-verification-upload.test.ts`; confirm validation cases fail.
- [ ] **Step 4: Implement** private Cloudinary upload, authorized delivery, cleanup and three-file multipart middleware; each file limit is 5 MB.
- [ ] **Step 5: Run the focused test** and confirm invalid inputs are rejected before storage is called.
- [ ] **Step 6: Commit** as `feat(identity): add private identity image storage`.

### Task 3: Add user profile and verification domain fields

**Files:**
- Modify: `server/src/features/users/users.model.ts`
- Modify: `server/src/features/identity_verifications/identity_verifications.model.ts`
- Modify: `server/src/features/identity_verifications/identity-verification.ports.ts`
- Test: `server/tests/uc03-models.test.ts`

**Interfaces:**
- User address shape: `{ province: string; district: string; ward: string; street: string }`.
- The `StoredIdentityImage` type from Task 2 is used for each identity image; never persist public delivery URLs for identity assets.
- Identity record fields: `userId`, `phone`, `idCardNumber`, `frontImage`, `backImage`, `selfie`, `status`, `rejectionReason`, `submittedAt`, `reviewedBy`, `reviewedAt`.

- [ ] **Step 1: Add failing model tests** for defaults/enums, one-pending partial unique index, historical rejected records, and verified ID card uniqueness.
- [ ] **Step 2: Run** `cd server; npm test -- uc03-models.test.ts`; confirm expected fields/indexes are absent.
- [ ] **Step 3: Implement** typed Mongoose subdocuments and indexes. Store Cloudinary public IDs and delivery metadata for identity assets; retain URL/publicId avatar semantics appropriate to public avatar delivery.
- [ ] **Step 4: Run the focused test** and confirm model/index assertions pass.
- [ ] **Step 5: Commit** as `feat(identity): add UC03 profile and verification fields`.

### Task 4: Implement user profile and avatar APIs

**Files:**
- Create: `server/src/features/users/users.ports.ts`
- Create: `server/src/features/users/users.service.ts`
- Create: `server/src/features/users/users.controller.ts`
- Create: `server/src/features/users/users.routes.ts`
- Create: `server/src/features/users/user-avatar-upload.ts`
- Modify: `server/src/features/users/users.ports.ts`
- Modify: `server/src/app/router.ts` and app dependency composition
- Test: `server/tests/users-profile-api.test.ts`

**Interfaces:**
- `UsersService.getProfile(userId: string): Promise<UserProfileDto>`.
- `UsersService.updateProfile(userId: string, patch: UpdateProfileInput): Promise<UserProfileDto>`.
- `UsersService.uploadAvatar(userId: string, file: UploadedImage): Promise<{ avatarUrl: string }>`.
- `UserAvatarStorage.upload(buffer: Buffer, mimeType: string): Promise<{ url: string; publicId: string }>`.
- Profile DTO allowlist: `id`, `fullName`, `email`, `phone`, `avatarUrl`, `address`, `verificationStatus`, `role`.

- [ ] **Step 1: Add failing API tests** for authenticated GET/PATCH, unknown-field rejection, address validation, avatar upload, public response allowlist, and identity-field lock for verified accounts.
- [ ] **Step 2: Run** `cd server; npm test -- users-profile-api.test.ts`; confirm failures.
- [ ] **Step 3: Implement** profile service/controller/routes and inject user repository plus avatar storage through ports.
- [ ] **Step 4: Run the focused test** and confirm profile behavior passes.
- [ ] **Step 5: Commit** as `feat(users): add profile and avatar endpoints`.

### Task 5: Implement identity submission and latest-status APIs

**Files:**
- Create: `server/src/features/identity_verifications/identity-verification.schemas.ts`
- Create: `server/src/features/identity_verifications/identity-verification.service.ts`
- Create: `server/src/features/identity_verifications/identity-verification.controller.ts`
- Create: `server/src/features/identity_verifications/identity-verification.routes.ts`
- Modify: `server/src/app/router.ts` and app dependency composition
- Test: `server/tests/identity-verification-user-api.test.ts`

**Interfaces:**
- `IdentityVerificationService.submit(userId: string, input: SubmissionInput, files: SubmissionFiles): Promise<SubmissionReceipt>`.
- `IdentityVerificationService.getLatest(userId: string): Promise<LatestVerificationDto | null>`.
- `SubmissionFiles = { frontImage: UploadedImage; backImage: UploadedImage; selfie: UploadedImage }`.

- [ ] **Step 1: Add failing tests** for required fields, VN phone and 9/12 digit ID card validation, duplicate pending conflict (including duplicate-key race), verified-user conflict, rejected resubmission/history, latest reason visibility, owner isolation, and upload/persistence failure cleanup.
- [ ] **Step 2: Run** `cd server; npm test -- identity-verification-user-api.test.ts`; confirm failures.
- [ ] **Step 3: Implement** schema validation, parallel image upload with cleanup on partial failure, submission persistence, status update, and owner-scoped latest response. Translate duplicate key to `409 VERIFICATION_ALREADY_PENDING`.
- [ ] **Step 4: Run the focused test** and confirm submission/status behavior passes.
- [ ] **Step 5: Commit** as `feat(identity): add user verification submission flow`.

### Task 6: Implement Admin queue, protected detail, and review lifecycle

**Files:**
- Modify: `server/src/features/identity_verifications/identity-verification.service.ts`
- Modify: `server/src/features/identity_verifications/identity-verification.routes.ts`
- Modify: `server/src/features/identity_verifications/identity-verification.controller.ts`
- Create/modify: shared notification/event port and `server/src/app` wiring
- Test: `server/tests/identity-verification-admin-api.test.ts`

**Interfaces:**
- `listQueue(query: { page: number; limit: number; status: VerificationStatus }): Promise<PaginatedResult<AdminQueueItem>>`.
- `getAdminDetail(adminId: string, verificationId: string): Promise<AdminVerificationDetail>` with authorized image delivery references.
- `review(adminId: string, verificationId: string, input: { action: 'approve' | 'reject'; rejectionReason?: string }): Promise<ReviewReceipt>`.
- `IdentityVerificationEvents.publishStatusChanged(userId: string, status: VerificationStatus, rejectionReason?: string): Promise<void>`.

- [ ] **Step 1: Add failing tests** for non-Admin denial, queue filtering/pagination, Admin-only document access, rejection reason requirement, invalid/non-pending review, concurrent review, synchronized user status, persistent notification, and realtime event publication.
- [ ] **Step 2: Run** `cd server; npm test -- identity-verification-admin-api.test.ts`; confirm failures.
- [ ] **Step 3: Implement** Admin routes with `authenticate` + `requireAdmin`, safe user summaries, authorized image delivery, conditional pending transition, user state update, persistent notification creation and event publication through an injected port wired from app.
- [ ] **Step 4: Run the focused test** and confirm only one concurrent review succeeds and state remains consistent.
- [ ] **Step 5: Commit** as `feat(identity): add admin verification review flow`.

### Task 7: Integrate and verify UC03 backend behavior

**Files:**
- Modify: `server/src/app/router.ts`, dependency composition, and feature README files
- Test: `server/tests/uc03-integration.test.ts`

**Interfaces:** Uses the profile, submission and Admin route factories created in Tasks 4–6.

- [ ] **Step 1: Add integration tests** for `unverified → pending → rejected → pending → verified`, profile privacy, route-level role enforcement, and notifications/events on both final decisions.
- [ ] **Step 2: Run** `cd server; npm test -- uc03-integration.test.ts`; confirm integration failures before final wiring.
- [ ] **Step 3: Wire** all UC03 routers and storage/event adapters through the app composition root; update feature READMEs with route and private image behavior.
- [ ] **Step 4: Run** `cd server; npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; confirm all complete successfully.
- [ ] **Step 5: Commit** as `feat(uc03): complete profile and identity verification backend`.

## Self-Review

- Spec coverage: profile read/update/avatar (Task 4); document storage/security (Task 3); submission/status/history (Tasks 2 and 5); Admin queue/detail/review (Task 6); notification/realtime wiring (Tasks 6–7); API wiring and checks (Task 7).
- Input and failure coverage: MIME/signature mismatch, oversized/missing multipart inputs, duplicate-key races, concurrent decisions, authorization/privacy boundaries, and upload/database failures are pinned in their owning task tests.
- Type flow: `StoredIdentityImage` is defined in Task 2, stored by Task 3's schema, and returned by Task 2 storage adapter; Tasks 5–6 receive authorized delivery through the port. `RequestActor` is established in Task 1 and used by all route guards.
- No UI or unrelated marketplace work is included.
