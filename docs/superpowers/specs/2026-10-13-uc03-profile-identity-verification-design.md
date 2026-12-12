# UC03: User Profile Management & Identity Verification Backend Specification

**Date:** 2026-10-13  
**Status:** In Review (Brainstorming Complete)  
**Target Project:** `toyflow-backend` (Express 5 + TypeScript + Mongoose + MongoDB Atlas)  
**Spec Path:** `docs/superpowers/specs/2026-10-13-uc03-profile-identity-verification-design.md`

---

## 1. Intent and Why

In the ToyFlow ecosystem (a peer-to-peer and platform toy rental, exchange, and resale marketplace), high trust between participants is critical. Users rent high-value toys and transact with other members, making identity authenticity essential to prevent fraud, toy loss, or unauthorized account takeovers.

Use Case 03 (UC03) establishes the trust foundation (BF-01):
1. **User Profile Management:** Users can view and update their profile details (avatar, structured delivery address).
2. **KYC / Identity Verification Submission:** Users submit photos of their Citizen ID Card (CCCD - front and back), a portrait selfie, phone number, and ID card number to be verified.
3. **Verification Lifecycle & Moderation:** Admins review the pending queue to approve or reject with specific reasons. The user receives real-time and persistent notifications, views the rejection reason if rejected, and is allowed to resubmit a corrected dossier.
4. **Identity Tamper Protection:** Once verified, core identity fields (`fullName`, `phone`, `idCardNumber`) are permanently locked against unauthorized modifications to preserve platform trust integrity.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Profile Management:** Provide endpoints to view the current authenticated user's profile and update personal details (avatar, structured address).
- **Structured Address:** Store recipient/shipping address in structured components: `province`, `district`, `ward`, and `street` (detailed address line).
- **KYC Submission:** Allow authenticated users to upload front/back CCCD and selfie images along with phone and ID card number, switching status to `pending`.
- **Duplicate Prevention:** Enforce the rule that a user cannot submit multiple parallel requests while one is already `pending`.
- **Admin Review Queue:** Provide admins with paginated, filterable queues of pending identity verifications.
- **Decision & Feedback:** Allow admins to approve (`verified`) or reject (`rejected`) a verification dossier with an explicit `rejectionReason`.
- **Permanent Identity Lock:** Once a user reaches `verified` status, prevent regular profile update endpoints from changing `fullName`, `phone`, or `idCardNumber`.
- **Notifications:** Create a database record in `Notification` and emit a real-time event via `Socket.IO` upon approval or rejection.
- **Media Storage Integration:** Integrate Cloudinary for secure asset uploads:
  - `toyflow/avatars` for user profile photos.
  - `toyflow/kyc_documents` for sensitive identity card and selfie photos.
- **Conformance:** Follow the established ToyFlow API conventions (`ApiResponse<T>`, `ApiErrorResponse`, `PaginatedApiResponse<T>`, Zod validation).

### Non-Goals
- Automated AI/OCR verification (e.g. automated reading of ID card text). Verification is performed manually by human Admins in this phase.
- Third-party government database or eKYC biometric face-matching API integration (outside project scope).
- Public access to KYC documents (must be restricted to Admin and the submitting User).

### Anti-Goals
- **Leaking Identity Documents:** ID card photos and selfies must never be exposed in public user profile endpoints or directory listings.
- **Identity Swapping After Verification:** Verified users must never be allowed to change their legal name or phone number via self-service profile updates.

---

## 3. Constraints & Technical Stack

- **Runtime & Framework:** Node.js >= 20, Express 5.x (`"express": "^5.1.0"`).
- **Language:** TypeScript (ES Modules, `"type": "module"`, Strict Mode).
- **Database:** MongoDB Atlas via Mongoose (`mongoose: ^8.19.1`).
- **File Upload & Storage:** `multer` (in-memory buffer storage) + `cloudinary` SDK.
- **Realtime:** Socket.IO server mounted at application initialization.
- **Architectural Hierarchy:** Strict adherence to `server/docs/backend-architecture.md`:
  - `config/shared/infrastructure -> features -> app`
  - Feature-to-feature direct imports are forbidden. Cross-cutting logic communicates through shared ports or the `app` composition root.
- **API Standards:** Adherence to `docs/superpowers/specs/2026-10-12-api-conventions-design.md`.

---

## 4. Architectural Decisions & Domain Model

### 4.1 Domain Entities & Schemas

#### User Entity Update (`src/features/users/users.model.ts`)
The `User` document is extended with profile, address, and verification status:

```typescript
// Sub-schema for structured address
const addressSchema = new Schema({
  province: { type: String, trim: true },
  district: { type: String, trim: true },
  ward: { type: String, trim: true },
  street: { type: String, trim: true } // số nhà, tên đường
}, { _id: false });

// Extended User Schema fields:
// avatarUrl: { type: String, default: null }
// address: { type: addressSchema, default: null }
// idCardNumber: { type: String, default: null, trim: true }
// verificationStatus: {
//   type: String,
//   enum: ['unverified', 'pending', 'verified', 'rejected'],
//   default: 'unverified',
//   required: true
// }
```

Index updates:
- Partial unique index on `idCardNumber` for verified users to prevent multiple accounts using the same ID card:
  `userSchema.index({ idCardNumber: 1 }, { unique: true, partialFilterExpression: { verificationStatus: 'verified', idCardNumber: { $exists: true, $ne: null } }, name: 'id_card_unique' });`

#### IdentityVerification Entity Update (`src/features/identity_verifications/identity_verifications.model.ts`)
The `IdentityVerification` document stores the submission history:

```typescript
const identityVerificationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  idCardNumber: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  frontImageUrl: { type: String, required: true },
  backImageUrl: { type: String, required: true },
  selfieUrl: { type: String, required: true },
  status: {
    type: String,
    enum: ['pending', 'verified', 'rejected'],
    default: 'pending',
    required: true
  },
  rejectionReason: { type: String, default: null, trim: true },
  submittedAt: { type: Date, default: Date.now },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null }
}, { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } });
```

Existing Indexes:
- `one_pending_per_user`: `{ userId: 1 }` with `{ unique: true, partialFilterExpression: { status: 'pending' } }`
- `user_history`: `{ userId: 1, submittedAt: -1 }`
- `admin_queue`: `{ status: 1, submittedAt: 1 }`

---

### 4.2 Cloudinary Storage Setup

#### Environment Variables (`server/.env` and `.env.example`)
```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

#### Upload Infrastructure
- A shared storage utility in `src/infrastructure/storage/cloudinary.ts` initializes the Cloudinary v2 SDK.
- Multer configuration in `src/shared/middleware/upload.ts`:
  - Memory storage buffer (`multer.memoryStorage()`) to avoid writing temporary files to local disk.
  - File filters restricting mime types to `image/jpeg`, `image/png`, `image/webp`.
  - Max file size: 5MB per image.
  - Streaming upload to Cloudinary using `cloudinary.uploader.upload_stream` targeting specified folders (`toyflow/avatars` or `toyflow/kyc_documents`).

---

### 4.3 API Endpoints & Contracts

#### Feature: `users`
Mounted under `/api/v1/users`:

1. **`GET /api/v1/users/profile`**
   - **Auth:** Required (Bearer Token)
   - **Description:** Retrieve profile of the currently logged-in user.
   - **Response `200`:**
     ```json
     {
       "success": true,
       "data": {
         "id": "67098e1b34e12c001a123456",
         "fullName": "Nguyen Van A",
         "email": "user@example.com",
         "phone": "0912345678",
         "avatarUrl": "https://res.cloudinary.com/.../avatar.jpg",
         "address": {
           "province": "TP Hồ Chí Minh",
           "district": "Quận 1",
           "ward": "Phường Bến Nghé",
           "street": "123 Lê Lợi"
         },
         "idCardNumber": "079099001234",
         "verificationStatus": "verified",
         "role": "user"
       }
     }
     ```

2. **`PATCH /api/v1/users/profile`**
   - **Auth:** Required (Bearer Token)
   - **Payload:**
     ```json
     {
       "fullName": "Nguyen Van B", // optional
       "avatarUrl": "https://res.cloudinary.com/...", // optional
       "address": {
         "province": "TP Hà Nội",
         "district": "Quận Ba Đình",
         "ward": "Phường Kim Mã",
         "street": "456 Kim Mã"
       }
     }
     ```
   - **Business Rules:**
     - If `user.verificationStatus === 'verified'`:
       - Any attempt to modify `fullName` or `phone` or `idCardNumber` in the payload must return `400 Bad Request` or `403 Forbidden` (`IDENTITY_LOCKED`, "Cannot modify verified personal identity details.").
       - Only `avatarUrl` and `address` fields can be updated.
     - If `user.verificationStatus !== 'verified'`:
       - User can update `fullName`, `avatarUrl`, and `address`.
   - **Response `200`:** Updated user profile.

3. **`POST /api/v1/users/avatar`**
   - **Auth:** Required (Bearer Token)
   - **Content-Type:** `multipart/form-data` (field: `avatar`)
   - **Description:** Uploads file to Cloudinary `toyflow/avatars`, updates `user.avatarUrl`, and returns the URL.

---

#### Feature: `identity_verifications`
Mounted under `/api/v1/identity-verifications`:

1. **`POST /api/v1/identity-verifications`**
   - **Auth:** Required (Bearer Token)
   - **Content-Type:** `multipart/form-data`
   - **Form Fields:**
     - `frontImage` (file, required)
     - `backImage` (file, required)
     - `selfie` (file, required)
     - `idCardNumber` (string, required, 9 or 12 digits)
     - `phone` (string, required, valid VN phone number)
   - **Pre-conditions & Validation:**
     - If user already has `verificationStatus === 'verified'`: Return `400 Bad Request` (`ALREADY_VERIFIED`, "User is already verified.").
     - If user already has a pending verification: Return `409 Conflict` (`VERIFICATION_ALREADY_PENDING`, "A verification request is already pending review.").
   - **Processing:**
     - Upload files to Cloudinary `toyflow/kyc_documents`.
     - Create `IdentityVerification` document with status `'pending'`.
     - Update user's `verificationStatus = 'pending'`, and save `idCardNumber` / `phone`.
   - **Response `201`:**
     ```json
     {
       "success": true,
       "data": {
         "id": "67098e1b34e12c001a123999",
         "status": "pending",
         "submittedAt": "2026-10-13T13:30:00.000Z"
       },
       "message": "Verification request submitted successfully."
     }
     ```

2. **`GET /api/v1/identity-verifications/my-latest`**
   - **Auth:** Required (Bearer Token)
   - **Description:** Get the most recent verification submission for the logged-in user (to view status, rejection reason, or review status).
   - **Response `200`:**
     ```json
     {
       "success": true,
       "data": {
         "id": "67098e1b34e12c001a123999",
         "status": "rejected",
         "rejectionReason": "Ảnh mặt sau CCCD bị mờ, không đọc được số.",
         "submittedAt": "2026-10-13T10:00:00.000Z",
         "reviewedAt": "2026-10-13T12:00:00.000Z"
       }
     }
     ```

3. **`GET /api/v1/identity-verifications` (Admin Queue)**
   - **Auth:** Required (Bearer Token + Role `admin`)
   - **Query Params:** `page`, `limit`, `status` (default: `pending`)
   - **Response `200`:** Paginated response following `PaginatedApiResponse<T>` containing verification requests with user summary (`fullName`, `email`).

4. **`GET /api/v1/identity-verifications/:id` (Admin Detail)**
   - **Auth:** Required (Bearer Token + Role `admin`)
   - **Description:** Retrieve full verification details including high-resolution image URLs and user details.

5. **`PATCH /api/v1/identity-verifications/:id/review` (Admin Action)**
   - **Auth:** Required (Bearer Token + Role `admin`)
   - **Body:**
     ```json
     {
       "action": "approve" // or "reject"
       "rejectionReason": "Ảnh bị mờ" // required if action === "reject"
     }
     ```
   - **Processing:**
     - Find `IdentityVerification` by `id`. Ensure status is currently `pending`.
     - If `action === 'approve'`:
       - Set `verification.status = 'verified'`, `reviewedBy = admin._id`, `reviewedAt = new Date()`.
       - Update User: `verificationStatus = 'verified'`.
       - Create `Notification`:
         - `title`: "Xác minh danh tính thành công"
         - `body`: "Hồ sơ xác minh danh tính của bạn đã được phê duyệt."
         - `type`: "identity_verification_approved"
       - Emit Socket.IO event `notification:new` and `identity_verification:status_changed` to room `user_${userId}`.
     - If `action === 'reject'`:
       - Set `verification.status = 'rejected'`, `rejectionReason`, `reviewedBy = admin._id`, `reviewedAt = new Date()`.
       - Update User: `verificationStatus = 'rejected'`.
       - Create `Notification`:
         - `title`: "Yêu cầu xác minh danh tính bị từ chối"
         - `body`: `Lý do: ${rejectionReason}. Bạn có thể gửi lại hồ sơ mới.`
         - `type`: "identity_verification_rejected"
       - Emit Socket.IO event to room `user_${userId}`.
   - **Response `200`:**
     ```json
     {
       "success": true,
       "data": {
         "id": "67098e1b34e12c001a123999",
         "status": "verified",
         "reviewedAt": "2026-10-13T13:45:00.000Z"
       },
       "message": "Verification request approved successfully."
     }
     ```

---

## 5. Security & Data Integrity Safeguards

1. **Strict File Upload Validation:**
   - Only allow image MIME types (`image/jpeg`, `image/png`, `image/webp`). Reject executable or SVG files to prevent XSS.
   - Enforce 5MB limit per file via Multer.
2. **Access Control on Document Images:**
   - Regular users cannot access `/api/v1/identity-verifications` or another user's verification documents.
   - Only the owning user can see their own latest request (`/my-latest`).
3. **Atomic Status Updates:**
   - Use Mongoose transactions or atomic `findOneAndUpdate` operations where needed to ensure the `IdentityVerification` state and `User.verificationStatus` remain strictly in sync.
4. **Idempotent Lock:**
   - A verified user cannot submit new KYC requests or alter their legal identification fields through standard self-service endpoints.

---

## 6. What's Left to the Builder

The builder implementing this specification has the flexibility to decide:
1. **Helper Organization:** Place Cloudinary streaming helpers under `src/infrastructure/storage/` or `src/shared/utils/`.
2. **Multer Middleware Setup:** Create single-file and multi-file middleware helpers in `src/shared/middleware/upload.ts`.
3. **Zod Validation Details:** Implement request schemas (`updateProfileSchema`, `reviewVerificationSchema`) conforming to `zod-to-openapi`.
4. **Socket.IO Room Naming:** Exact event name conventions used by existing realtime architecture (e.g., `user:${userId}` vs `user_${userId}`).
