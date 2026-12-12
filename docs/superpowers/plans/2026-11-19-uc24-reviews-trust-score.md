# UC24 Đánh giá, Trust Score và chặn đặt thuê (UC07) – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hai bên của một đơn thuê Completed đánh giá nhau trong 14 ngày. Tin đăng có điểm trung bình. Mỗi user có Trust Score được tính lại từ dữ liệu gốc. Renter điểm thấp bị chặn thuê món có cọc cao và được đưa vào danh sách cho Admin cho phép thuê hoặc giữ hạn chế.

**Architecture:**
- Model `Review` mới, `ReviewService` cho route người dùng và route công khai.
- `TrustScoreService` làm ba việc:
  - tính lại điểm từ `reviews`, `order_status_histories` và `disputes` trong 180 ngày, rồi ghi vào `user.trust`;
  - quyết định có chặn đặt thuê hay không;
  - đưa người bị chặn vào hàng đợi.
- `TrustReviewService` phục vụ Admin.
- Đơn thuê, khiếu nại và đánh giá gọi tính lại điểm qua port `TrustRecomputer` được inject từ `container.ts`. Port này được gọi **sau khi commit**, có await và nuốt lỗi.

**Tech Stack:** Express 5 + Mongoose 8 (TypeScript, ESM), Vitest + supertest + MongoMemoryServer replica set (`tests/helpers/replset.ts`).

**Spec:** `docs/superpowers/specs/2026-11-19-uc24-reviews-trust-score-design.md`

> **Lệch so với spec (cần báo người dùng):** spec mô tả việc tính lại điểm sau sự kiện "qua domain event". Kế hoạch đổi sang gọi port `TrustRecomputer` inject trực tiếp, vì hai lý do:
> - `registerEventHandlers()` chạy trước `createContainer()` nên handler không lấy được service;
> - test (`buildRentalApp`) không đăng ký handler nào, nên event chạy bất đồng bộ sẽ làm test chập chờn.
>
> Hành vi giữ nguyên như spec: chạy sau commit, lỗi không làm hỏng hành động chính, và bước tính lại lúc đặt thuê vẫn là lưới an toàn.

## Global Constraints

- Làm trên nhánh `feature/uc17-19-disputes`. **Không tự commit**: bước Commit chỉ ghi lệnh để người dùng tự chạy.
- Chỉ làm đơn thuê (`orderType: 'rental_order'`). Không làm frontend, không viết script chuyển đổi dữ liệu.
- Response theo mẫu `{ success: true, data }`. Lỗi dùng `AppError(status, code, message, details?)`. Câu báo cho người dùng viết bằng tiếng Việt; tên trong code và comment viết bằng tiếng Anh.
- Danh sách phân trang trả về `{ items, total, page, limit }`, giống `DisputeService.listMine`. Mặc định `page=1`, `limit=20`, `limit` tối đa 50.
- Cấu hình mới trong `RentalSettings` / `DEFAULT_RENTAL_SETTINGS` (key DB là `rental.<tên>`): `reviewWindowDays: 14`, `minReviewsForTrust: 3`, `trustDepositCap: 500000`, `trustOverrideDays: 30`. `minTrustScore: 30` giữ nguyên.
- Hằng số trong code (`src/constants/trust.ts`): `TRUST_WINDOW_DAYS = 180`, `TRUST_RATING_MULTIPLIER = 20`, `TRUST_CANCEL_PENALTY = 5`, `TRUST_DISPUTE_PENALTY = 10`.
- Công thức: `reviewCount < minReviewsForTrust ⇒ score = null`, ngược lại `score = clamp(round(20·avg − 5·cancellations − 10·disputesLost), 0, 100)`.
- Đánh giá:
  - `userRating` và `toyRating` là số nguyên 1–5. `toyRating` bắt buộc với Renter, bị cấm với Owner.
  - `comment` không bắt buộc. Sau khi trim, chuỗi rỗng coi như không có. Tối đa 1000 ký tự.
- Thời hạn đánh giá tính đến `settlement.settledAt + reviewWindowDays × 86_400_000 ms`, tính cả mốc cuối.
- Mã lỗi mới: `409 ORDER_NOT_COMPLETED`, `409 REVIEW_WINDOW_CLOSED`, `409 ALREADY_REVIEWED`, `409 TRUST_REVIEW_NOT_PENDING`, `404 USER_NOT_FOUND`. Dùng lại các mã cũ: `400 CONTACT_DETAILS_NOT_ALLOWED`, `404 RENTAL_NOT_FOUND`, `404 TOY_NOT_FOUND`, `400 VALIDATION_ERROR`, `403 RENTER_RESTRICTED`.
- `RENTER_RESTRICTED` (mới): message `"Điểm tin cậy chưa đủ để thuê món đồ có tiền cọc này. Yêu cầu đã được chuyển cho quản trị viên xem xét."`, `details: { score, minTrustScore, depositCap }`.
- Không bao giờ trả SĐT hay email của người đánh giá ra route công khai. Trên route Admin, SĐT được che bằng `maskPhone` (`src/utils/phone.ts`).

## Review Focus

1. **Đơn Completed qua phán quyết khiếu nại.** `settledAt` do `rental-disputable-orders.ts` ghi. Đơn này phải đánh giá được như mọi đơn khác. → test ở Task 3.
2. **Tin đã ẩn hoặc bị gỡ sau khi đơn hoàn tất.** Renter vẫn đánh giá được, `toy.rating` vẫn được cộng. Route công khai `/toys/:id/reviews` của tin không còn `active` trả `404 TOY_NOT_FOUND`. → test ở Task 3 và Task 4.
3. **Nhận xét chỉ toàn khoảng trắng.** Lưu như không có nhận xét, không báo lỗi. → test ở Task 3.
4. **Tin thuê không có `depositPrice`.** Coi cọc là 0, không bao giờ bị chặn. → test ở Task 6.
5. **Renter đang trong hàng đợi lại bị chặn lần nữa.** `requestedAt` giữ nguyên và Admin không bị báo lần hai. → test ở Task 6.

---

### Task 1: Cấu hình, hằng số và model

**Files:**
- Create: `server/src/constants/trust.ts`
- Modify: `server/src/types/rental-order.types.ts` (`RentalSettings`, `DEFAULT_RENTAL_SETTINGS`)
- Modify: `server/src/services/system-setting.service.ts` (danh sách `keys`)
- Modify: `server/src/models/user.model.ts` (`trust` schema + `IUser.trust`)
- Modify: `server/src/models/toy.model.ts` (`rating`)
- Create: `server/src/models/review.model.ts` (file đang rỗng); thêm export vào `server/src/models/index.ts`
- Test: `server/tests/review-model.test.ts`, `server/tests/system-setting.test.ts` (thêm case)

**Interfaces:**
- Produces:
  - `TRUST_WINDOW_DAYS`, `TRUST_RATING_MULTIPLIER`, `TRUST_CANCEL_PENALTY`, `TRUST_DISPUTE_PENALTY` từ `constants/trust.ts`.
  - `type ReviewDirection = 'RENTER_TO_OWNER' | 'OWNER_TO_RENTER'`.
  - `type TrustDecision = 'ALLOW' | 'KEEP_RESTRICTED'`.
  - `Review` model và `IReview { _id; orderType: 'rental_order'; orderId; direction: ReviewDirection; reviewerId; revieweeId; toyId; userRating: number; toyRating?: number; comment?: string; createdAt; updatedAt }`.
  - Các index: `review_once_per_order` (unique `{orderType, orderId, reviewerId}`), `reviewee_reviews` (`{revieweeId:1, createdAt:-1}`), `toy_reviews` (`{toyId:1, direction:1, createdAt:-1}`).
  - `IUser.trust`:
    ```
    { score?: number|null; reviewCount?; ratingAverage?: number|null; cancellations?; disputesLost?; computedAt?;
      review?: { requestedAt?: Date; lastBlocked?: { attemptAt: Date; toyId; depositAmount: number } };
      override?: { allowedUntil?: Date; decidedBy?; decidedAt? };
      lastDecision?: { decision: TrustDecision; reason: string; scoreAtDecision: number|null; decidedBy; decidedAt } }
    ```
    `score` vẫn `min:0 max:100` và cho phép `null`.
  - `IToy.rating?: { sum: number; count: number }`, mặc định `{0,0}`.

- [ ] **Step 1: Viết test lỗi**
  - `review-model.test.ts`:
    - `rejects a second review by the same reviewer for the same order`: hai lần `Review.create` cùng `{orderType, orderId, reviewerId}` thì lần hai ném lỗi duplicate key (`isDuplicateKeyError(err, 'review_once_per_order')` là `true`).
    - `rejects userRating outside 1–5 and non-integers`: 0, 6, 4.5 đều fail khi validate.
    - `toy rating defaults to 0/0`: `Toy.create` mới có `rating` bằng `{ sum: 0, count: 0 }`.
  - `system-setting.test.ts`:
    - `defaults the review and trust settings`: `getRentalSettings()` trả về `reviewWindowDays 14, minReviewsForTrust 3, trustDepositCap 500000, trustOverrideDays 30`.
    - Khi đặt key `rental.trustDepositCap = '800000'` thì đọc ra `800000`.
- [ ] **Step 2: Chạy test, xác nhận fail.**
  Lệnh: `cd server && npx vitest run tests/review-model.test.ts tests/system-setting.test.ts`
  Kết quả mong đợi: FAIL (thiếu `Review`, thiếu key).
- [ ] **Step 3: Cài đặt** đúng các Interfaces ở trên. `userRating` và `toyRating` dùng `min:1, max:5` cùng validator `Number.isInteger`. `comment` có `maxlength: 1000`.
- [ ] **Step 4: Chạy lại hai file test trên, rồi chạy `npm run typecheck`.** Kết quả mong đợi: PASS, typecheck 0 lỗi.
- [ ] **Step 5: Commit (đưa lệnh cho người dùng)**
  ```bash
  git add server/src/constants/trust.ts server/src/types/rental-order.types.ts server/src/services/system-setting.service.ts server/src/models server/tests/review-model.test.ts server/tests/system-setting.test.ts
  git commit -m "feat(reviews): thêm model Review, trường trust/rating và cấu hình đánh giá"
  ```

### Task 2: Tính Trust Score

**Files:**
- Create: `server/src/services/trust-score.ts` (hàm thuần)
- Create: `server/src/interfaces/trust.ports.ts`
- Create: `server/src/services/trust-score.service.ts`
- Create: `server/tests/helpers/review-fixtures.ts`
- Test: `server/tests/trust-score.test.ts`

**Interfaces:**
- Consumes: hằng số và model từ Task 1. `RentalSettingsProvider` và `Clock` từ `interfaces/rental-order.ports.ts`.
- Produces:
  - `computeTrustScore(input: { reviewCount: number; ratingAverage: number | null; cancellations: number; disputesLost: number; minReviews: number }): number | null`, trong `trust-score.ts`.
  - `interface TrustSnapshot { score: number | null; reviewCount: number; ratingAverage: number | null; cancellations: number; disputesLost: number; computedAt: Date }`.
  - `interface TrustRecomputer { recompute(userId: string): Promise<TrustSnapshot>; recomputeQuietly(userIds: string[]): Promise<void> }`, trong `trust.ports.ts`.
  - `class TrustScoreService implements TrustRecomputer`:
    - `constructor(deps: { clock: Clock; settings: RentalSettingsProvider; notifier: RentalNotifier; userModel?; reviewModel?; historyModel?; rentalOrderModel?; disputeModel? })`.
    - `recomputeQuietly` chạy `recompute` cho từng id, `console.error` khi lỗi và không bao giờ ném lỗi.
  - `countFaultCancellations(userId: string, since: Date): Promise<number>` là method riêng của `TrustScoreService`. Đây là chỗ duy nhất cần sửa khi merge UC14.
  - Helpers cho test, trong `review-fixtures.ts`:
    - `seedReceivedReviews(revieweeId: string, ratings: number[], at: Date, direction?: ReviewDirection): Promise<void>`: tạo đơn giả bằng ObjectId mới, mỗi rating một reviewer mới.
    - `createCompletedRental(opts: { renterId; ownerId; toyId; settledAt: Date }): Promise<RentalOrderDoc>`: tạo thẳng `RentalOrder` với `status: 'COMPLETED'` và `settlement.settledAt`. Builder đọc `rental-order.model.ts` để điền các trường bắt buộc.

Cách tính trong `recompute(userId)`, với `since = now − 180 ngày`:
- Lấy `reviews` có `revieweeId = userId`, `createdAt ≥ since`; tính `count` và trung bình `userRating`.
- Lấy `cancellations` từ `OrderStatusHistory` với `orderType 'rental_order'`, `newStatus 'EXPIRED'`, `notes 'system:PAYMENT'`, `occurredAt ≥ since`, sau đó join với `RentalOrder` có `renterId = userId`.
- Lấy `disputesLost` từ các `Dispute` có `status 'resolved'`, `respondentId = userId`, `resolution.verdict ∈ {CLAIMANT_FAVORED, PARTIAL}`, `resolution.resolvedAt ≥ since`.
- `$set` tất cả các trường của snapshot vào `trust.*` bằng **một** lệnh `updateOne`. Không đụng `review`, `override`, `lastDecision`.
- `ratingAverage` làm tròn 2 chữ số khi lưu. Còn `computeTrustScore` dùng trung bình chưa làm tròn.

- [ ] **Step 1: Viết test lỗi** trong `trust-score.test.ts`:
  - Phần hàm thuần `computeTrustScore`:
    - `{count 2, avg 5, …, minReviews 3}` cho ra `null`.
    - `{3, 4.6667, 0, 0}` cho ra `93`.
    - `{3, 5, 0, 0}` cho ra `100`.
    - `{3, 4, 1, 1}` cho ra `65`.
    - `{3, 1, 3, 0}` cho ra `5`.
    - `{3, 1, 3, 1}` cho ra `0` (bị kẹp về 0).
  - Phần service, với `FakeClock('2026-11-19T03:00:00Z')`:
    - `scores from reviews received in the last 180 days`: ba đánh giá `[5,5,4]` cách đây 10 ngày, cộng một đánh giá `1★` cách đây 181 ngày. Kết quả `{score:93, reviewCount:3}`, và đọc từ DB ra `user.trust.score === 93`.
    - `counts both owner and renter roles`: hai đánh giá theo `RENTER_TO_OWNER` và một theo `OWNER_TO_RENTER`, cho ra `reviewCount 3`.
    - `penalises payment expiry of the renter only`:
      - đơn của user (vai Renter) có history `EXPIRED` với note `system:PAYMENT` thì tính `cancellations 1`;
      - đơn có `system:OWNER_RESPONSE` thì không tính;
      - đơn mà user là Owner, có `system:PAYMENT`, cũng không tính.
    - `penalises the respondent of CLAIMANT_FAVORED and PARTIAL only`:
      - user là respondent với `CLAIMANT_FAVORED`: tính 1;
      - user là respondent với `PARTIAL`: tính 1;
      - user là claimant với `RESPONDENT_FAVORED`: không tính;
      - user là respondent, dispute resolve cách đây 181 ngày: không tính.

      Kết quả `disputesLost 2`.
    - `keeps review/override/lastDecision untouched`: user đã có `trust.review.requestedAt` và `lastDecision`. Sau `recompute`, hai trường này còn nguyên.
    - `recomputeQuietly swallows errors`: truyền id không hợp lệ thì promise vẫn resolve.
- [ ] **Step 2: Chạy test, xác nhận fail.** Lệnh: `npx vitest run tests/trust-score.test.ts`. Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces và cách tính ở trên.
- [ ] **Step 4: Chạy test, xác nhận pass.** Chạy `npx vitest run tests/trust-score.test.ts` và `npm run typecheck`. Kết quả mong đợi: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/services/trust-score.ts server/src/services/trust-score.service.ts server/src/interfaces/trust.ports.ts server/tests/helpers/review-fixtures.ts server/tests/trust-score.test.ts
  git commit -m "feat(trust): tính Trust Score từ đánh giá, lượt hết hạn thanh toán và tranh chấp thua"
  ```

### Task 3: Gửi và xem đánh giá của đơn thuê

**Files:**
- Create: `server/src/validations/review.validation.ts`
- Create: `server/src/services/review.service.ts`, `server/src/services/review.mapper.ts`
- Create: `server/src/controllers/review.controller.ts`
- Create: `server/src/routes/review.routes.ts`
- Modify: `server/src/routes/rental-order.routes.ts` (thêm tham số `reviewService`, `router.use(createRentalReviewRouter(reviewService))`), `server/src/routes/index.ts`, `server/src/container.ts` (thêm `trustScoreService`, `reviewService` vào `Container` và `ContainerOverrides`)
- Test: `server/tests/review-submit.test.ts`

**Interfaces:**
- Consumes:
  - `TrustRecomputer` (Task 2);
  - `hasBlockedContactDetails(text)` từ `utils/contact-details.ts`;
  - `isDuplicateKeyError(err, 'review_once_per_order')`;
  - `withTransaction`;
  - `RentalNotifier`.
- Produces:
  - `validateSubmitReviewInput(body: unknown): SubmitReviewInput`, với `SubmitReviewInput = { userRating: number; toyRating?: number; comment?: string }`.
    - Chỉ kiểm tra kiểu và khoảng giá trị. Quy tắc `toyRating` theo vai do service kiểm tra.
  - `class ReviewService`:
    - `constructor(deps: { clock; settings; notifier; trust: TrustRecomputer; reviewModel?; rentalOrderModel?; toyModel?; userModel? })`.
    - `submitRentalReview(actor: RequestActor, orderId: string, input: SubmitReviewInput): Promise<ReviewDto>`.
    - `getRentalReviews(actor: RequestActor, orderId: string): Promise<OrderReviewsDto>`.
  - `ReviewDto = { id; direction; reviewer: { id; fullName; avatar? }; userRating; toyRating?; comment?; createdAt }`.
  - `OrderReviewsDto = { myReview: ReviewDto | null; theirReview: ReviewDto | null; canReview: boolean; reviewDeadline: string | null }`.
    - `reviewDeadline` là ISO string, bằng `null` khi đơn chưa Completed.
    - `canReview` là `true` khi đơn đã Completed, chưa quá hạn và chưa có `myReview`.
  - Route: `POST /rentals/:id/reviews` (201), `GET /rentals/:id/reviews` (200). Cả hai cần `authenticate, requireActor`.

Thứ tự kiểm tra trong `submitRentalReview`:
1. Đơn tồn tại và người gọi là `renterId` hoặc `ownerId`. Nếu không: `404 RENTAL_NOT_FOUND`. Áp dụng cả khi id sai định dạng.
2. Validate input.
3. `toyRating` phải đi đúng vai, sai thì `400 VALIDATION_ERROR`.
4. `status` phải là `COMPLETED`, nếu không: `409 ORDER_NOT_COMPLETED`.
5. Còn trong thời hạn, nếu không: `409 REVIEW_WINDOW_CLOSED`.
6. Có thông tin liên hệ: `400 CONTACT_DETAILS_NOT_ALLOWED`.
7. Trong transaction: tạo review, và nếu có `toyRating` thì chạy `$inc {'rating.sum': toyRating, 'rating.count': 1}`. Lỗi duplicate key trả `409 ALREADY_REVIEWED`.
8. Sau khi commit:
   - gọi `trust.recomputeQuietly([revieweeId])`;
   - gửi thông báo cho reviewee: `{ title: 'Bạn có đánh giá mới', body: 'Đơn thuê <code> vừa được đánh giá <userRating>★.' }`. Gửi lỗi thì bỏ qua.

- [ ] **Step 1: Viết test lỗi** trong `review-submit.test.ts`, dùng `buildRentalApp(clock)` và `createCompletedRental` với `settledAt = 2026-11-01T03:00:00Z`:
  - `renter reviews owner and toy`:
    - `POST {userRating:5, toyRating:4, comment:'Đồ chơi sạch, giao đúng hẹn'}` trả về 201, `data.direction === 'RENTER_TO_OWNER'`.
    - `Toy.rating` là `{sum:4, count:1}`.
    - `owner.trust.reviewCount === 1` và `owner.trust.score === null`.
    - `notifier.sent` có một bản ghi cho owner, title `'Bạn có đánh giá mới'`.
  - `owner reviews renter without toyRating`: `{userRating:3}` trả 201 với `direction 'OWNER_TO_RENTER'`. Toy rating không đổi.
  - `rejects toyRating from owner and missing toyRating from renter`: cả hai trả `400 VALIDATION_ERROR`.
  - `rejects ratings 0, 6, 4.5 and '5'`: trả `400 VALIDATION_ERROR`.
  - `rejects comments with phone, email or link`:
    - `'Gọi 0912 345 678'`, `'mail a@b.com'`, `'xem https://shop.vn'` đều trả `400 CONTACT_DETAILS_NOT_ALLOWED`;
    - không có review nào được lưu.
  - `rejects comment longer than 1000 chars`: trả `400 VALIDATION_ERROR`.
  - `stores a whitespace-only comment as no comment`: gửi `comment:'   '` thì trả 201, `data.comment` là undefined. *(Review Focus 3)*
  - `rejects orders not completed`: đơn `RETURNED` trả `409 ORDER_NOT_COMPLETED`.
  - `window is inclusive at 14 days`:
    - `clock.set(settledAt + 14·86_400_000)` thì trả 201;
    - với một đơn khác, thời điểm `+1 ms` sau mốc đó thì trả `409 REVIEW_WINDOW_CLOSED`.
  - `rejects a second review and concurrent duplicates`:
    - gửi lần hai: `409 ALREADY_REVIEWED`;
    - hai request song song (`Promise.all`): kết quả gồm một 201 và một 409, `Toy.rating.count === 1`.
  - `hides the order from outsiders`: người thứ ba nhận `404 RENTAL_NOT_FOUND`.
  - `reviews an order completed by a dispute verdict`: đơn có history `DISPUTING → COMPLETED` và `settledAt` do `RentalDisputableOrders.settleDispute` ghi. Dùng một khiếu nại đã resolve, theo các bước trong `tests/dispute-resolve.test.ts`. Kết quả: 201. *(Review Focus 1)*
  - `reviews after the toy was hidden`: toy `status:'hidden'` vẫn trả 201 và `rating.count` tăng lên 1. *(Review Focus 2)*
  - `GET shows my and their review with deadline`:
    - sau khi renter đánh giá, renter đọc được `canReview:false, myReview.userRating 5, theirReview null, reviewDeadline '2026-11-15T03:00:00.000Z'`;
    - owner đọc được `canReview:true`.
- [ ] **Step 2: Chạy test, xác nhận fail.** Lệnh: `npx vitest run tests/review-submit.test.ts`. Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** validation, service, mapper, controller, route và nối vào container (`TrustScoreService` được tạo trước `rentalDeps`).
- [ ] **Step 4: Chạy lại**, kèm `npx vitest run tests/rental-*.test.ts` để chắc router đơn thuê không hỏng. Kết quả mong đợi: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/validations/review.validation.ts server/src/services/review.service.ts server/src/services/review.mapper.ts server/src/controllers/review.controller.ts server/src/routes server/src/container.ts server/tests/review-submit.test.ts
  git commit -m "feat(reviews): Renter và Owner đánh giá nhau trong 14 ngày sau khi đơn thuê hoàn tất"
  ```

### Task 4: Đánh giá công khai và điểm trung bình của tin

**Files:**
- Modify: `server/src/services/review.service.ts`, `server/src/validations/review.validation.ts`, `server/src/controllers/review.controller.ts`, `server/src/routes/review.routes.ts`, `server/src/routes/index.ts`
- Modify: `server/src/types/toy-catalog.types.ts` (dòng ~17 và ~59: thêm `rating`), `server/src/repositories/toy-catalog.repository.ts` (projection dòng ~19, mapping dòng ~64), `server/src/repositories/atlas-toy-catalog.repository.ts` (dòng ~275 và ~339), `server/src/services/toy-catalog.service.ts`, `server/src/services/toy-listing.service.ts` (DTO dòng ~100)
- Test: `server/tests/review-public.test.ts`, thêm case vào `server/tests/toy-catalog-api.test.ts`

**Interfaces:**
- Consumes: `ReviewService`, `ReviewDto` (Task 3).
- Produces:
  - `toRatingSummary(rating?: { sum: number; count: number }): { average: number | null; count: number }`, trong `review.mapper.ts`. `average` làm tròn 1 chữ số và bằng `null` khi `count` là 0. Đây là nơi duy nhất tính `average`.
  - `ReviewService.listToyReviews(toyId: string, query: ReviewListQuery): Promise<Paginated<ReviewDto>>`:
    - chỉ lấy `direction 'RENTER_TO_OWNER'`, mới nhất trước;
    - toy phải `active`, nếu không trả `404 TOY_NOT_FOUND`.
  - `ReviewService.listUserReviews(userId: string, query: ReviewListQuery & { role?: 'owner' | 'renter' }): Promise<Paginated<ReviewDto>>`:
    - `role 'owner'` lọc `RENTER_TO_OWNER`, `role 'renter'` lọc `OWNER_TO_RENTER`;
    - user không tồn tại thì `404 USER_NOT_FOUND`.
  - `validateReviewListQuery(query: unknown): ReviewListQuery & { role? }`.
  - Route công khai, dùng `optionalAuth` hoặc không cần auth: `GET /toys/:id/reviews`, `GET /users/:id/reviews`.
    - Route của `/toys` mount **trước** `createToyListingRouter`.
    - Route `/users/:id/reviews` mount **trước** `router.use('/users', authenticate, ...)` để không bị bắt đăng nhập.
  - Các DTO catalog (danh sách và chi tiết) và DTO "tin của tôi" có thêm `rating: { average: number | null; count: number }`.

- [ ] **Step 1: Viết test lỗi**
  - `review-public.test.ts`:
    - `lists toy reviews newest first without contact data`:
      - hai đánh giá `RENTER_TO_OWNER` và một `OWNER_TO_RENTER` trên cùng toy;
      - gọi `GET /api/v1/toys/:id/reviews` không cần token, nhận `total 2`, `items[0]` là đánh giá mới hơn;
      - `items[0].reviewer` chỉ có các key `id`, `fullName`, `avatar`. Kiểm tra bằng `Object.keys`, không có `phone` hay `email`.
    - `hidden toy reviews are 404`: toy `hidden` trả `404 TOY_NOT_FOUND`. *(Review Focus 2)*
    - `lists user reviews filtered by role`: `?role=owner` trả `total 2`, `?role=renter` trả `total 1`, `?role=x` trả `400 VALIDATION_ERROR`.
    - `pagination`: `?limit=51` trả 400; `?limit=1&page=2` trả về đúng đánh giá thứ hai.
  - `toy-catalog-api.test.ts`:
    - `detail shows rating summary`: toy có `rating {sum:9,count:2}` thì chi tiết trả `rating {average:4.5,count:2}`.
    - Toy tạo bằng `collection.insertOne` không có trường `rating` thì trả `{average:null,count:0}`.
    - Danh sách cũng có trường `rating`.
- [ ] **Step 2: Chạy test, xác nhận fail.** Lệnh: `npx vitest run tests/review-public.test.ts tests/toy-catalog-api.test.ts`. Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4: Chạy test, xác nhận pass.** Chạy hai file trên cùng với `tests/toy-listing-api.test.ts` và `tests/toy-catalog-age-filter.test.ts`. Kết quả mong đợi: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src server/tests/review-public.test.ts server/tests/toy-catalog-api.test.ts
  git commit -m "feat(reviews): xem đánh giá công khai của tin và người dùng, hiện điểm trung bình của tin"
  ```

### Task 5: Tính lại điểm sau phán quyết và sau khi đơn hết hạn thanh toán

**Files:**
- Modify: `server/src/services/rental-order-core.ts` (`RentalOrderServiceDeps.trust: TrustRecomputer`, lưu vào `protected readonly trust`)
- Modify: `server/src/services/rental-system.service.ts` (`expire`: sau khi chuyển trạng thái thành công với `kind === 'PAYMENT'`, gọi `await this.trust.recomputeQuietly([updated.renterId.toString()])`)
- Modify: `server/src/services/dispute.service.ts` (deps thêm `trust: TrustRecomputer`; trong `resolve`, sau khi commit và **trước** `notifyResolved`, gọi `recomputeQuietly([claimantId, respondentId])`)
- Modify: `server/src/container.ts`, `server/tests/helpers/rental-fixtures.ts` (nếu cần)
- Test: thêm case vào `server/tests/trust-score.test.ts` (`describe('recompute hooks')`)

**Interfaces:**
- Consumes: `TrustRecomputer` (Task 2).
- Produces: không có interface mới. `rentalDeps` trong container giờ chứa `trust`.

- [ ] **Step 1: Viết test lỗi**
  - `payment expiry recomputes the renter`:
    - renter đã có `seedReceivedReviews([4,4,4])` và đã `recompute`, nên đang có `score 80`;
    - tạo đơn `ACCEPTED` hết hạn thanh toán rồi gọi `container.rentalSystemService.expire(orderId, 'PAYMENT')`;
    - kết quả: `renter.trust.score === 75` và `cancellations === 1`.
  - `owner response expiry does not change the renter`: gọi `expire(..., 'OWNER_RESPONSE')` thì `cancellations` vẫn là 0.
  - `dispute verdict recomputes both parties`:
    - làm theo các bước trong `tests/dispute-resolve.test.ts` để resolve với `CLAIMANT_FAVORED`;
    - respondent có `disputesLost === 1`;
    - claimant có `trust.computedAt` được cập nhật (không còn `undefined`).
- [ ] **Step 2: Chạy test, xác nhận fail.** Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4: Chạy test, xác nhận pass.** Chạy `npx vitest run tests/trust-score.test.ts tests/dispute-*.test.ts tests/rental-timer.test.ts`. Kết quả mong đợi: PASS.
  - `dispute-resolve.test.ts:371` đọc hồ sơ **trước** khi resolve nên vẫn ra `trustScore 80`. Nếu fail vì thứ tự, seed `[4,4,4]` cho claimant thay vì sửa assertion.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/services/rental-order-core.ts server/src/services/rental-system.service.ts server/src/services/dispute.service.ts server/src/container.ts server/tests
  git commit -m "feat(trust): tính lại điểm sau phán quyết khiếu nại và khi đơn hết hạn thanh toán"
  ```

### Task 6: Chặn đặt thuê và đưa vào hàng đợi Admin

**Files:**
- Modify: `server/src/services/trust-score.service.ts` (thêm `assertMayRent`)
- Modify: `server/src/services/trust-score.ts` (thêm `shouldEnterQueue`)
- Modify: `server/src/services/rental-order.service.ts:107-145` (`assertCanRent` nhận thêm `mode: 'quote' | 'create'`; thay đoạn kiểm tra điểm ở dòng 131–134)
- Modify: `server/src/interfaces/trust.ports.ts` (thêm `assertMayRent` vào port, hoặc thêm port `RentGate` riêng; builder chọn)
- Test: `server/tests/trust-restriction.test.ts`; sửa `server/tests/rental-create.test.ts:105-120`, `server/tests/rental-review.test.ts` (seed đánh giá thay cho việc gán `trust.score`)

**Interfaces:**
- Consumes: `recompute` (Task 2), `notifyAdmins(notifier, userModel, title, body)` từ `services/admin-notify.ts`.
- Produces:
  - `shouldEnterQueue(trust: IUser['trust'], score: number | null): boolean`:
    - `false` nếu đã có `review.requestedAt`;
    - `true` nếu chưa có `lastDecision`;
    - `true` nếu `lastDecision.decision === 'ALLOW'` (đến đây nghĩa là quyền miễn chặn đã hết hạn);
    - `score !== lastDecision.scoreAtDecision` nếu `KEEP_RESTRICTED`.
  - `TrustScoreService.assertMayRent(userId: string, toy: { _id; depositPrice?: number }, mode: 'quote' | 'create'): Promise<void>`:
    - Gọi `recompute` trước.
    - Bị chặn khi: `score !== null && score < minTrustScore && (depositPrice ?? 0) > trustDepositCap && !(override.allowedUntil > now)`.
    - Khi bị chặn với `mode 'create'`:
      - `$set trust.review.lastBlocked = { attemptAt: now, toyId, depositAmount }`;
      - nếu `shouldEnterQueue` thì `$set trust.review.requestedAt = now`, dùng điều kiện filter `'trust.review.requestedAt': { $exists: false }`, và chỉ gọi `notifyAdmins(..., 'Có người dùng cần xem xét điểm tin cậy', '<fullName> bị chặn đặt thuê món cọc <depositAmount>đ (điểm <score>).')` khi `modifiedCount === 1`.
    - Cuối cùng ném `RENTER_RESTRICTED` (theo Global Constraints).
    - Với `mode 'quote'`: chỉ ném lỗi, không ghi gì.

- [ ] **Step 1: Viết test lỗi** trong `trust-restriction.test.ts`, gọi qua HTTP `POST /api/v1/rentals` và `/rentals/quote`.
  - Chuẩn bị: renter `seedReceivedReviews([1,1,1])`, cho ra `score 20`; toy cọc `600_000`; một user `ADMIN`.
  - `blocks low score with high deposit and queues once`:
    - tạo đơn trả `403 RENTER_RESTRICTED` với `details {score:20,minTrustScore:30,depositCap:500000}`;
    - `trust.review.requestedAt` được đặt;
    - `lastBlocked.depositAmount 600000`;
    - admin nhận đúng một thông báo.
    - Thử lại lần hai (sau `clock.advanceHours(1)`) vẫn 403, nhưng `requestedAt` không đổi và admin vẫn chỉ có một thông báo. *(Review Focus 5)*
  - `allows deposit equal to the cap`: cọc `500_000` thì trả 201.
  - `allows toys without depositPrice`: toy `$unset depositPrice` thì trả 201. *(Review Focus 4)*
  - `does not block with fewer than 3 reviews`: `[1,1]` thì trả 201.
  - `allows score at or above threshold`: `[2,2,1]` cho `score 33` thì trả 201.
  - `quote reports but does not queue`: `/quote` trả 403 `RENTER_RESTRICTED`, `requestedAt` không có, admin không nhận thông báo.
  - `override in force allows; expired override re-queues`:
    - `override.allowedUntil = now + 1 ngày` thì trả 201;
    - `clock.advanceHours(25)`, kèm `lastDecision {ALLOW, scoreAtDecision:20}`, thì trả 403 và `requestedAt` được đặt.
  - `KEEP_RESTRICTED re-queues only when the score changed`:
    - `lastDecision {KEEP_RESTRICTED, scoreAtDecision:20}`, không có `requestedAt`: trả 403, không có `requestedAt`, nhưng `lastBlocked` vẫn được ghi;
    - seed thêm một `2★` (`score` thành 25): trả 403 và `requestedAt` được đặt.
  - `recomputes before checking`: user có `trust.score` cũ là 90 nhưng đánh giá thực tế là `[1,1,1]` thì vẫn trả 403.
  - Trong `rental-create.test.ts`, thay `createUser({ trust: { score: 29 } })` bằng user được seed `[1,1,1]` và toy cọc 600_000. Case biên `score 30` đổi thành `[2,2,1]` cho `score 33`, kỳ vọng 201.
- [ ] **Step 2: Chạy test, xác nhận fail.** Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.**
  - `assertCanRent` gọi `this.trust.assertMayRent(actor.userId, toy, mode)` ở đúng vị trí đoạn kiểm tra cũ.
  - `quote` truyền `'quote'`, `create` truyền `'create'`.
  - Không còn đọc `user.trust` trong `assertCanRent`.
- [ ] **Step 4: Chạy test, xác nhận pass.**
  - Chạy `npx vitest run tests/trust-restriction.test.ts tests/rental-*.test.ts`. Kết quả mong đợi: PASS.
  - `rental-review.test.ts` ("owner detail shows renter trust") phải seed `[4,4,4]` cho renter để `trustScore 80` có được qua `recompute`.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/services server/src/interfaces/trust.ports.ts server/tests
  git commit -m "feat(trust): chặn đặt thuê khi điểm thấp và cọc vượt mức, đưa vào danh sách Admin xem xét"
  ```

### Task 7: Danh sách xem xét của Admin

**Files:**
- Create: `server/src/services/trust-review.service.ts`, `server/src/controllers/trust-review.controller.ts`, `server/src/routes/trust-review-admin.routes.ts`, `server/src/validations/trust-review.validation.ts`
- Modify: `server/src/routes/index.ts` (`router.use('/admin/trust-reviews', authenticate, createAdminTrustReviewRouter(container.trustReviewService))`), `server/src/container.ts`
- Test: `server/tests/trust-review-admin.test.ts`

**Interfaces:**
- Consumes:
  - `TrustScoreService.recompute` (Task 2);
  - `getAdminContext(req)`, `adminAuditEntry(context, action, target)`, `writeAuditLog(entry, session)` từ `repositories/audit-log.repository.ts`;
  - `maskPhone`;
  - `RentalNotifier`.
- Produces:
  - `TrustReviewService.list(query: { page; limit }): Promise<Paginated<TrustQueueItemDto>>`:
    - sắp theo `trust.review.requestedAt` tăng dần, dùng index `trust_review_queue`;
    - `TrustQueueItemDto = { userId; fullName; phone (đã che); score; reviewCount; ratingAverage; cancellations; disputesLost; requestedAt; lastBlocked: { attemptAt; toyId; toyTitle; depositAmount } | null }`.
  - `TrustReviewService.detail(userId: string): Promise<TrustReviewDetailDto>`:
    - gọi `recompute` trước;
    - trả các trường của item, cộng thêm `override`, `lastDecision`, `reviews` (20 đánh giá mới nhất trong 180 ngày, kiểu `ReviewDto`), `expiredOrders` (`{ orderId; code; expiredAt }[]`, tối đa 20) và `disputesLost` (`{ disputeId; code; verdict; resolvedAt }[]`, tối đa 20);
    - user không tồn tại: `404 USER_NOT_FOUND`.
  - `TrustReviewService.decide(context: AdminContext, userId: string, input: { decision: TrustDecision; reason: string }): Promise<TrustReviewDetailDto>`:
    - Trong một transaction:
      - `updateOne({ _id, 'trust.review.requestedAt': { $exists: true } }, { $unset requestedAt, $set lastDecision {decision, reason, scoreAtDecision: trust.score ?? null, decidedBy, decidedAt: now}, và nếu ALLOW thì $set override {allowedUntil: now + trustOverrideDays·86_400_000, decidedBy, decidedAt} })`;
      - nếu `matchedCount 0` thì trả `409 TRUST_REVIEW_NOT_PENDING`;
      - `writeAuditLog(adminAuditEntry(context, decision === 'ALLOW' ? 'trust.allow' : 'trust.keep_restricted', { kind: 'USER', id: userId }), session)`.
    - Sau khi commit, gửi thông báo cho user:
      - ALLOW: `{ title: 'Bạn đã được cho phép đặt thuê', body: 'Quản trị viên cho phép bạn đặt thuê đến <dd/MM/yyyy>. Lý do: <reason>' }`;
      - KEEP: `{ title: 'Hạn chế đặt thuê được giữ nguyên', body: 'Lý do: <reason>' }`.
  - `validateTrustDecisionInput(body): { decision; reason }`: `reason` sau trim dài 10–500 ký tự.
  - Route: `GET /admin/trust-reviews`, `GET /admin/trust-reviews/:userId`, `POST /admin/trust-reviews/:userId/decision`, cả ba dùng `requireAdmin`.

- [ ] **Step 1: Viết test lỗi**
  - `lists the queue oldest first with masked phone`:
    - hai user có `requestedAt` lần lượt là T−2h và T−1h, một user không có;
    - kết quả `total 2`, `items[0]` là user T−2h;
    - `phone` không chứa đủ chuỗi SĐT gốc;
    - `lastBlocked.toyTitle` được điền.
  - `rejects non-admins`: user thường gọi bất kỳ route nào cũng nhận 403.
  - `detail lists the evidence`: user có 3 đánh giá, 1 đơn hết hạn do `system:PAYMENT` và 1 dispute thua. Kết quả `reviews.length 3`, `expiredOrders.length 1`, `disputesLost.length 1`.
  - `ALLOW grants 30 days and leaves the queue`: `POST {decision:'ALLOW', reason:'Đã liên hệ, người dùng hợp tác tốt'}` trả 200, và:
    - `override.allowedUntil` bằng `now + 30 ngày`;
    - `requestedAt` không còn;
    - `lastDecision.scoreAtDecision === 20`;
    - có một dòng `AuditLog` `{action:'trust.allow', target_type:'USER'}`;
    - user nhận thông báo `'Bạn đã được cho phép đặt thuê'`.
    - Sau đó user tạo đơn cọc 600k thì được 201 (đi xuyên qua Task 6).
  - `KEEP_RESTRICTED records the decision`: có audit `trust.keep_restricted`, không có `override`.
  - `validates reason`: `reason:'ngắn'` trả `400 VALIDATION_ERROR`; `decision:'X'` trả 400.
  - `rejects users not in the queue`: trả `409 TRUST_REVIEW_NOT_PENDING`.
  - `two admins at once`: hai request song song cho kết quả một 200 và một 409, và chỉ có một dòng audit.
- [ ] **Step 2: Chạy test, xác nhận fail.** Kết quả mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.**
- [ ] **Step 4: Chạy test, xác nhận pass.** Lệnh: `npx vitest run tests/trust-review-admin.test.ts`. Kết quả mong đợi: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src server/tests/trust-review-admin.test.ts
  git commit -m "feat(trust): Admin xem danh sách bị chặn, cho phép thuê hoặc giữ hạn chế"
  ```

### Task 8: Tài liệu API, OpenAPI và chạy toàn bộ

**Files:**
- Create: `server/docs/api/reviews.md` (đánh giá, Trust Score, danh sách Admin; ghi rõ công thức và các mã lỗi)
- Modify: `server/docs/api/rentals.md` (`RENTER_RESTRICTED` mới, kèm ghi chú thay đổi hành vi), `server/docs/models.md` (`reviews`, `users.trust`, `toys.rating`)
- Create: `server/src/routes/review.openapi.ts`, `server/src/routes/trust-review.openapi.ts`, theo mẫu `dispute.openapi.ts`. Đăng ký ở nơi `dispute.openapi.ts` đang được đăng ký.

- [ ] **Step 1: Viết tài liệu và OpenAPI** cho bảy route mới: `POST/GET /rentals/:id/reviews`, `GET /toys/:id/reviews`, `GET /users/:id/reviews`, và ba route `/admin/trust-reviews`.
- [ ] **Step 2: Chạy toàn bộ kiểm tra.**
  Lệnh: `cd server && npm run typecheck && npm run lint && npm test`
  Kết quả mong đợi: typecheck và lint không có lỗi, toàn bộ test pass (so với số test trước khi bắt đầu, không có test nào bị bỏ qua thêm).
- [ ] **Step 3: Kiểm tra trang `/api/v1/docs`.** Chạy `npm run dev`, mở trang và xác nhận bảy route mới hiện ra.
- [ ] **Step 4: Commit**
  ```bash
  git add server/docs server/src/routes/review.openapi.ts server/src/routes/trust-review.openapi.ts server/src/config/openapi.ts
  git commit -m "docs(reviews): tài liệu API đánh giá, Trust Score và danh sách xem xét của Admin"
  ```
