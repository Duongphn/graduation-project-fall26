# UC05 – Khai báo an toàn khi đăng tin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người đăng tin cho thuê/bán phải tick đủ cam kết an toàn trước khi gửi tin. Server bắt buộc cam kết và lưu `safetyDeclaredAt`. Tin bán cần 3–8 ảnh như tin thuê.

**Architecture:** Server có thêm hàm kiểm tra trong `validations/toy-listing.validation.ts`, được gọi từ `create`/`update` của `ToyListingService` trước khi tải ảnh lên, và một trường `safetyDeclaredAt` trên model Toy. Frontend có thêm trường `safety` trong schema zod, một section checkbox mới trong form, và gửi `safetyDeclaration=true` trong `FormData`.

**Tech Stack:** Server: Express + Mongoose + Vitest/supertest (TypeScript). Frontend: React + react-hook-form + zod + antd + Vitest/Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-18-uc05-listing-safety-declaration-design.md`

## Global Constraints

- Làm trên nhánh `UC5`. **Không tự commit.** Bước "Commit" chỉ ghi lệnh để người dùng tự chạy.
- Chỉ áp dụng cho `listingType` `rent` và `sell`. Bài quyên góp (`donate`) không đổi: không cần cam kết, giữ 3–10 ảnh.
- Mã lỗi: `400 SAFETY_DECLARATION_REQUIRED`, `details: { field: 'safetyDeclaration' }`, message "Vui lòng xác nhận cam kết an toàn trước khi đăng tin."
- Chỉ nhận cờ cam kết khi giá trị là `true` (JSON) hoặc `"true"` (multipart). Mọi giá trị khác coi như chưa cam kết.
- Giới hạn ảnh: `rent: { min: 3, max: 8 }`, `sell: { min: 3, max: 8 }`.
- Tin cũ không cần chuyển đổi dữ liệu. `safetyDeclaredAt` không bắt buộc trong schema Mongoose.
- Câu chữ hiển thị trên giao diện bằng tiếng Việt; tên trong code và comment bằng tiếng Anh, theo đúng file đang sửa.

## Review Focus

1. Gửi `safetyDeclaration=false`, `"on"` (giá trị mặc định của checkbox HTML) hoặc `"1"` thì phải bị từ chối, không được coi là đã cam kết. → test ở Task 2.
2. PATCH tin thuê chỉ để xoá một ảnh hoặc đổi tên, không kèm cam kết, thì bị từ chối và không ảnh nào bị tải lên hay bị xoá. → test ở Task 2.
3. Sửa bài quyên góp qua `PATCH /toys/:id` mà không kèm cam kết vẫn phải lưu được. → test ở Task 2.
4. Sau khi lưu bản sửa thành công, form reset về trạng thái chưa tick, nên lần lưu tiếp theo phải tick lại. → test ở Task 4.
5. Server trả `SAFETY_DECLARATION_REQUIRED` (ví dụ client cũ không gửi cờ) thì form hiện lỗi ngay ở mục cam kết, không chỉ hiện toast chung. → test ở Task 4.

---

### Task 1: Server – tin bán 3–8 ảnh

**Files:**
- Modify: `server/src/validations/toy-listing.validation.ts` (`LISTING_PHOTO_LIMITS.sell.min`)
- Modify: `server/docs/api/toys.md:162`
- Test: `server/tests/toy-listing-api.test.ts` (`MIN_PHOTOS`, test "takes 3 to 8 photos…", test "counts the photos of the new listing type…")

**Interfaces:**
- Produces: `LISTING_PHOTO_LIMITS.sell = { min: 3, max: 8 }`. Cảnh báo `TOO_FEW_PHOTOS` trong `toy-moderation.service.ts` dùng chung hằng này nên không cần sửa.

- [ ] **Step 1: Sửa test cho mốc mới**
  - `MIN_PHOTOS = { rent: 3, sell: 3 }` và sửa comment đi kèm.
  - Đổi tên test thành `'takes 3 to 8 photos for a rental and for a sale (GB-10)'`. `postListing(ctx, sellFields(), images(2))` → 400, message `'Please upload at least 3 photos.'`; `images(3)` cho tin bán → 201; `images(9)` cho tin bán → 400 `TOO_MANY_PHOTOS`.
  - Test "counts the photos of the new listing type": đổi tin thuê 3 ảnh sang `sell` không gửi ảnh nào → 200, `images` có độ dài 3. Xoá nhánh "tooFew"/"fourth.jpg" vì không còn đúng.
  - `server/tests/features/toy-moderation.test.ts` (~dòng 240–270): tin bán thiếu ảnh tạo bằng `photos(2)` thay vì `photos(3)`, tin "enough" dùng `photos(3)`, và `minPhotos` mong đợi đổi thành `[3, 3, 3]`.
- [ ] **Step 2: Chạy test, thấy fail**
  Run: `cd server && npx vitest run tests/toy-listing-api.test.ts`
  Expected: FAIL ở hai test trên (server vẫn đòi 4 ảnh).
- [ ] **Step 3: Đổi `sell.min` thành 3; sửa dòng 162 của `toys.md` thành "A rental or sale listing has 3 to 8 photos…"**
- [ ] **Step 4: Chạy lại**
  Run: `cd server && npx vitest run tests/toy-listing-api.test.ts tests/features/toy-moderation.test.ts`
  Expected: PASS
- [ ] **Step 5: Commit (người dùng tự chạy)**
  ```bash
  git add server/src/validations/toy-listing.validation.ts server/docs/api/toys.md server/tests
  git commit -m "feat(listings): tin bán nhận 3 đến 8 ảnh như tin thuê"
  ```

### Task 2: Server – bắt buộc và lưu cam kết an toàn

**Files:**
- Modify: `server/src/validations/toy-listing.validation.ts`
- Modify: `server/src/models/toy.model.ts` (`IToy`, `toySchema`)
- Modify: `server/src/interfaces/toy-listing.ports.ts` (`ToyListingDto`)
- Modify: `server/src/services/toy-listing.service.ts` (`mapToDto`, `create`, `update` / `applyEdit`)
- Modify: `server/docs/api/toys.md` (phần POST/PATCH `/toys`)
- Test: `server/tests/toy-listing-api.test.ts`, và các file khác gọi POST/PATCH `/api/v1/toys`: `toy-listing-auth.test.ts`, `toy-listing-review-fixes.test.ts`, `toy-catalog-api.test.ts`, `features/toy-categories.test.ts`, `rental-create.test.ts`

**Interfaces:**
- Produces:
  - `CreateToyListingInput.safetyDeclaration: boolean` và `UpdateToyListingInput.safetyDeclaration: boolean`, do `validateCreateToyListingInput` / `validateUpdateToyListingInput` điền vào (luôn có giá trị, `false` khi thiếu).
  - `assertSafetyDeclared(listingType: 'rent' | 'sell' | 'donate', declared: boolean): void`: với `rent`/`sell` mà `declared === false` thì ném lỗi theo Global Constraints, với `donate` thì không làm gì.
  - `IToy.safetyDeclaredAt?: Date`; `ToyListingDto.safetyDeclaredAt?: Date`.
  - Field request: `safetyDeclaration` (multipart `"true"` hoặc JSON `true`).

- [ ] **Step 1: Viết test mới** trong `toy-listing-api.test.ts`, `describe('safety declaration of the Owner (UC05)')`:
  - `'refuses a rent or sale listing without the declaration, and uploads nothing'`: POST `rentFields()` và `sellFields()` không có `safetyDeclaration` → 400, `error.code === 'SAFETY_DECLARATION_REQUIRED'`, `error.details.field === 'safetyDeclaration'`; `ctx.uploads` rỗng.
  - `'takes only true as the declaration'`: với từng giá trị `'false'`, `'on'`, `'1'` → 400 `SAFETY_DECLARATION_REQUIRED`.
  - `'stores when the Owner declared the toy safe'`: POST có `safetyDeclaration: 'true'` → 201, `body.safetyDeclaredAt` là chuỗi ngày hợp lệ; `storedToy(id).safetyDeclaredAt` là `Date`.
  - `'asks for the declaration again on every edit'`: PATCH chỉ có `{ title: 'New Title' }` → 400 `SAFETY_DECLARATION_REQUIRED`; PATCH `{ removeImagePublicIds: [...] }` không có cờ → 400, `ctx.deletions` rỗng và `ctx.uploads` không tăng; PATCH `{ title: 'New Title', safetyDeclaration: true }` → 200, `safetyDeclaredAt` mới hơn giá trị lúc tạo.
  - `'edits a donation post without the declaration'`: tạo tin rồi `Object.assign(storedToy(id), { listingType: 'donate', depositPrice: undefined })` (giống test sẵn có ở dòng ~947), PATCH `{ title: 'Donation Title' }` → 200.
- [ ] **Step 2: Chạy test, thấy fail**
  Run: `cd server && npx vitest run tests/toy-listing-api.test.ts -t "safety declaration"`
  Expected: FAIL (đang trả 201/200).
- [ ] **Step 3: Validation.** Thêm `parseSafetyDeclaration(raw: unknown): boolean` (chỉ trả `true` khi `raw === true || raw === 'true'`), gọi trong cả hai hàm validate. Thêm `SAFETY_DECLARATION_MESSAGE` và `assertSafetyDeclared` ngay sau `assertNoContactDetails`, cùng kiểu JSDoc.
- [ ] **Step 4: Model và DTO.** Thêm `safetyDeclaredAt: { type: Date }` vào `toySchema` (cạnh `quantity`), thêm field vào `IToy` và `ToyListingDto`. `mapToDto` chỉ đưa vào khi có giá trị: `...(doc.safetyDeclaredAt ? { safetyDeclaredAt: doc.safetyDeclaredAt } : {})`.
- [ ] **Step 5: Service.**
  - `create`: gọi `assertSafetyDeclared(validatedInput.listingType, validatedInput.safetyDeclaration)` ngay sau `assertNoContactDetails`; thêm `safetyDeclaredAt: new Date()` vào document mới.
  - `update`: sau khi tính `effectiveListingType`, và trước bước kiểm tra ảnh/tải ảnh lên, gọi `assertSafetyDeclared(isDonationPost(listing) ? 'donate' : effectiveListingType, validatedInput.safetyDeclaration)`. Trong `applyEdit`, gán `toy.safetyDeclaredAt = submittedAt` khi không phải bài quyên góp.
- [ ] **Step 6: Sửa test cũ để gửi cờ.** Thêm `safetyDeclaration: 'true'` vào `rentFields`/`sellFields` và các helper tạo tin của những file test ở mục Files. Thêm `safetyDeclaration: true` (với `.send`) hoặc `.field('safetyDeclaration', 'true')` (với multipart) vào mọi PATCH tin thuê/bán hiện có. Có thể tìm bằng `grep -n "patch(\`/api/v1/toys" server/tests -r`. Không thêm cờ vào các PATCH bài quyên góp.
- [ ] **Step 7: Docs.** Trong `server/docs/api/toys.md`, phần POST và PATCH: thêm field `safetyDeclaration` (bắt buộc với tin thuê/bán, mỗi lần sửa phải gửi lại), lỗi `400 SAFETY_DECLARATION_REQUIRED`, và `safetyDeclaredAt` trong response.
- [ ] **Step 8: Chạy toàn bộ kiểm tra server**
  Run: `cd server && npm run typecheck && npm run lint && npm test`
  Expected: không lỗi type hay lint, mọi test PASS.
- [ ] **Step 9: Commit (người dùng tự chạy)**
  ```bash
  git add server
  git commit -m "feat(listings): bắt buộc cam kết an toàn khi đăng và sửa tin thuê, bán"
  ```

### Task 3: Frontend – tin bán 3–8 ảnh

**Files:**
- Modify: `frontend/src/features/toy-listings/toy-listing-schema.ts` (`LISTING_PHOTO_LIMITS.sell.min`, comment)
- Test: `frontend/src/features/toy-listings/components/toy-listing-form.test.tsx` (test ở dòng ~128 và ~183)

**Interfaces:**
- Produces: `LISTING_PHOTO_LIMITS.sell = { min: 3, max: 8 }`.

- [ ] **Step 1: Sửa test.** Đổi test dòng ~128 thành `'asks for 3 photos for a rental and for a sale before it saves (MSG21)'`: còn 2 ảnh và chọn "Bán lại" thì hiện `'Vui lòng tải lên ít nhất 3 ảnh.'` và gợi ý `/từ 3 đến 8 ảnh/`. Test dòng ~183 giữ nguyên (nó kiểm tra số lấy từ `details.min` của server).
- [ ] **Step 2: Chạy, thấy fail**
  Run: `cd frontend && npx vitest run src/features/toy-listings/components/toy-listing-form.test.tsx`
  Expected: FAIL ở test vừa sửa.
- [ ] **Step 3: Đổi `sell.min` thành 3**, comment thành "thuê và bán đều 3–8 ảnh".
- [ ] **Step 4: Chạy lại**, Expected: PASS
- [ ] **Step 5: Commit (người dùng tự chạy)**
  ```bash
  git add frontend/src/features/toy-listings
  git commit -m "feat(web): tin bán cần tối thiểu 3 ảnh"
  ```

### Task 4: Frontend – mục cam kết an toàn trong form đăng/sửa tin

**Files:**
- Modify: `frontend/src/features/toy-listings/toy-listing-schema.ts`
- Create: `frontend/src/features/toy-listings/components/listing-safety-section.tsx`
- Modify: `frontend/src/features/toy-listings/components/toy-listing-form.tsx`
- Modify: `frontend/src/features/toy-listings/toy-listing-api.ts` (`appendListingFields`, `LISTING_ERROR_MESSAGES`)
- Test: `frontend/src/features/toy-listings/components/toy-listing-form.test.tsx`, `frontend/src/pages/toy-listing-editor-page.test.tsx`, và test API nếu có test cho `appendListingFields`

**Interfaces:**
- Consumes: field `safetyDeclaration` và lỗi `SAFETY_DECLARATION_REQUIRED` từ Task 2.
- Produces:
  - `LISTING_SAFETY_COMMITMENTS`: mảng `as const` gồm `{ key, title, hint }` với 5 key `noSharpParts`, `ageFitsSmallParts`, `batterySecured`, `notBannedAndClean`, `honestPhotos`. Tiêu đề lấy theo 5 mục trong spec. Phần gợi ý viết ngắn, builder tự viết.
  - `ListingSafetyKey = (typeof LISTING_SAFETY_COMMITMENTS)[number]['key']`.
  - `EMPTY_LISTING_SAFETY: Record<ListingSafetyKey, boolean>` (tất cả `false`).
  - `SAFETY_REQUIRED_MESSAGE = 'Vui lòng xác nhận đủ các cam kết an toàn.'`
  - `listingSchema` có thêm `safety: z.object({...5 key: z.boolean()})`; trong `superRefine`, nếu có mục `false` thì thêm issue `path: ['safety']` với `SAFETY_REQUIRED_MESSAGE`.
  - `ListingSafetySection(): JSX.Element` không nhận prop, đọc `control` qua `useFormContext<ListingFormValues>()` (form đã bọc `FormProvider`).

- [ ] **Step 1: Viết test** trong `toy-listing-form.test.tsx`:
  - Thêm helper `tickSafety(user)` tick cả 5 checkbox trong vùng `screen.getByRole('group', { name: /Cam kết an toàn/ })`.
  - `'does not save until every safety commitment is ticked'`: render form sửa tin, bấm "Lưu thay đổi" → hiện `'Vui lòng xác nhận đủ các cam kết an toàn.'`, `patch` không được gọi; tick đủ, bấm lưu → `patch` được gọi một lần, và `FormData` gửi đi có `get('safetyDeclaration') === 'true'`.
  - `'asks for the commitments again after an edit is saved'`: lưu thành công một lần, sau đó cả 5 checkbox đều `not.toBeChecked()`, và bấm lưu lần nữa thì `patch` không được gọi thêm.
  - `'shows the SAFETY_DECLARATION_REQUIRED refusal of the server at the commitments'`: `patch` reject với `AxiosError` có `data.error.code = 'SAFETY_DECLARATION_REQUIRED'` (làm giống test CONTACT_DETAILS ở dòng ~233) → thông báo `SAFETY_REQUIRED_MESSAGE` hiện trong vùng cam kết.
  - Thêm `await tickSafety(user)` trước mọi lần bấm lưu/đăng/gửi duyệt lại mà test mong lưu thành công, ở cả `toy-listing-form.test.tsx` và `toy-listing-editor-page.test.tsx`.
- [ ] **Step 2: Chạy, thấy fail**
  Run: `cd frontend && npx vitest run src/features/toy-listings src/pages/toy-listing-editor-page.test.tsx`
  Expected: FAIL (chưa có vùng "Cam kết an toàn").
- [ ] **Step 3: Schema.** Thêm các export ở mục Interfaces. `EMPTY_LISTING_VALUES` có thêm `safety: EMPTY_LISTING_SAFETY`.
- [ ] **Step 4: Section.** `listing-safety-section.tsx`: một `<fieldset>` có `<legend>` là "Cam kết an toàn (x/5)" để có role `group` và tên truy cập được, mỗi mục là một antd `Checkbox` có tiêu đề và gợi ý. Lỗi `errors.safety` hiện bằng `FieldError` từ `listing-form-primitives.tsx`. Kiểu trình bày giống `donation-safety-section.tsx`, nhưng dùng các primitive và class của `toy-listing.css`.
- [ ] **Step 5: Form.** Trong `toy-listing-form.tsx`:
  - `toSavedValues` luôn trả `safety: EMPTY_LISTING_SAFETY`, cả khi có `listing`, để bản sửa nào cũng bắt đầu chưa tick và `reset` sau khi lưu cũng xoá tick.
  - Render `<ListingSafetySection />` trong cột phải, ngay trước `ListingPublishPanel`, bọc `fieldset disabled={isSaving}`.
  - Trong `onError`: khi `getApiErrorCode(error) === 'SAFETY_DECLARATION_REQUIRED'` thì `setError('safety', { type: 'server', message: SAFETY_REQUIRED_MESSAGE }, { shouldFocus: true })`.
- [ ] **Step 6: API.** `appendListingFields` thêm `form.append('safetyDeclaration', 'true')`. Việc gửi chỉ xảy ra sau khi schema đã kiểm tra, nên lúc này các mục chắc chắn đã tick. `LISTING_ERROR_MESSAGES.SAFETY_DECLARATION_REQUIRED = SAFETY_REQUIRED_MESSAGE`.
- [ ] **Step 7: Chạy toàn bộ kiểm tra frontend**
  Run: `cd frontend && npm run lint && npm test && npm run build`
  Expected: không lỗi lint hay type, mọi test PASS, build thành công.
- [ ] **Step 8: Kiểm tra bằng mắt.** Chạy app, mở trang đăng tin: mục cam kết hiện trước nút Đăng; chưa tick đủ thì báo lỗi; tick đủ thì đăng được; tin bán 3 ảnh đăng được.
- [ ] **Step 9: Commit (người dùng tự chạy)**
  ```bash
  git add frontend/src
  git commit -m "feat(web): thêm cam kết an toàn bắt buộc khi đăng và sửa tin"
  ```
