# UC24 Đánh giá sau giao dịch, Trust Score và chặn đặt thuê (UC07) – Thiết kế backend

## Mục đích

- **UC24 Rate Transaction Partner:** sau khi đơn thuê Completed, hai bên chấm sao và để lại nhận xét cho nhau. Điểm của tin đăng và điểm tin cậy (Trust Score) được cập nhật theo.
- **UC07 Request Rental (luồng phụ):** Renter có Trust Score thấp không được thuê những món có tiền cọc cao. Admin có danh sách những người bị chặn và có thể cho họ thuê lại.

Trust Score là dữ liệu cho Owner xem khi duyệt đơn (UC08) và cho Admin xem trên màn kiểm duyệt, nên phải giải thích được bằng một công thức đơn giản.

Làm tiếp trên nhánh `feature/uc17-19-disputes`, vì Trust Score cần dùng kết quả phân xử khiếu nại.

## Hiện trạng (nhánh `feature/uc17-19-disputes`)

- `models/review.model.ts` là file rỗng. Chưa có endpoint đánh giá nào.
- `User.trust` có `score` (0–100) và `review.requestedAt`, kèm index `trust_review_queue` trên `trust.review.requestedAt`. Chưa có code nào ghi `score`.
- `RentalOrderService.assertCanRent` hiện chặn với `RENTER_RESTRICTED` khi `trust.score < minTrustScore` (30). Điều kiện này không xét tiền cọc, và nếu `score` chưa có thì không chặn. `assertCanRent` được dùng cho cả `quote` lẫn tạo đơn.
- `SystemSettingService.getRentalSettings()` đọc các key `rental.*` và có giá trị mặc định trong `DEFAULT_RENTAL_SETTINGS`.
- `utils/contact-details.ts` có bộ lọc chia hai mức. Mức "strong" (SĐT, email, link http/www) đang dùng để từ chối khi lưu tin đăng (`CONTACT_DETAILS_NOT_ALLOWED`).
- Đơn thuê thành `COMPLETED` theo ba đường, và cả ba đều ghi `settlement.settledAt`:
  - Owner quyết toán.
  - Hệ thống tự quyết toán khi hết hạn.
  - Admin phân xử khiếu nại (`settleDispute`).
- Đơn thuê không có chức năng tự hủy. UC14 nằm trên `feature/uc14-cancel-order-scheduler` và chưa được merge. Lỗi duy nhất hiện có thể quy cho Renter là đơn `EXPIRED` vì không thanh toán: `RentalSystemService.expire(orderId, 'PAYMENT')` ghi vào `OrderStatusHistory` với `notes: 'system:PAYMENT'`.
- Phân xử: `Dispute.resolution.verdict` nhận một trong ba giá trị `CLAIMANT_FAVORED | RESPONDENT_FAVORED | PARTIAL`. Mỗi dispute ghi rõ `claimantId` và `respondentId`.
- Luồng mua bán (Buyer/Seller) chưa có service nào, chỉ có model `PurchaseOrder`.
- `utils/domain-events.ts` là cơ chế event chạy trong cùng process. Event có thể bị mất nếu server dừng trước khi handler chạy.

## Mục tiêu

1. Trong 14 ngày sau khi đơn thuê Completed:
   - Renter đánh giá Owner và đồ chơi.
   - Owner đánh giá Renter.
   - Mỗi bên đánh giá đúng một lần và không sửa được.
2. Nhận xét có SĐT, email hoặc link thì bị từ chối.
3. Tin đăng có điểm trung bình và số lượt đánh giá, hiện ở trang chi tiết và danh sách tin.
4. Trust Score được tính lại sau mỗi đánh giá, mỗi phán quyết khiếu nại, mỗi lần đơn hết hạn vì Renter không thanh toán, và mỗi lần Renter đặt thuê.
5. Khi tạo đơn, Renter bị chặn nếu thỏa đồng thời các điều kiện sau:
   - điểm dưới ngưỡng,
   - đã đủ số đánh giá tối thiểu,
   - tiền cọc của món đồ lớn hơn mức cấu hình,
   - không có quyền miễn chặn còn hạn.

   Khi bị chặn, Renter được đưa vào danh sách Admin xem xét.
6. Admin xem danh sách đó, xem chi tiết điểm của từng người, rồi chọn **cho phép thuê** (miễn chặn trong N ngày) hoặc **giữ hạn chế**.

## Không làm

- Đơn mua: model và luật đã chừa sẵn (Buyer → Seller, Seller không đánh giá Buyer), nhưng chưa có endpoint vì chưa có đơn mua nào.
- Sửa, xóa hay trả lời đánh giá. Admin ẩn đánh giá vi phạm thuộc UC28/UC29 (báo cáo vi phạm), không làm ở đây.
- Lọc từ ngữ thô tục. Bộ lọc chỉ chặn thông tin liên hệ.
- Frontend.
- Màn cấu hình hệ thống (UC30). Các key mới đọc từ `system_settings` như những key `rental.*` hiện có.
- Đếm lượt tự hủy đơn. Phần này chừa sẵn chỗ và sẽ nối khi merge UC14 (xem phần Trust Score).

## Điều không được xảy ra

- Chặn hoặc làm hỏng đơn đang chạy. Việc chặn chỉ áp dụng lúc **tạo đơn mới**.
- Chặn Renter chưa đủ số đánh giá tối thiểu. UC ghi rõ: "sau đủ số đánh giá tối thiểu".
- Nhận xét lọt SĐT hoặc link ra trang công khai.
- Trust Score lệch so với dữ liệu gốc mà không có cách tự sửa. Vì vậy luôn **tính lại toàn bộ**, không cộng dồn.
- Một người đánh giá hai lần cho cùng một đơn, kể cả khi hai request đến cùng lúc.

## Cách làm đã chọn

| Cách | Mô tả | Đánh đổi | |
|---|---|---|---|
| **A. Tính lại toàn bộ khi có sự kiện, lưu vào user** | `recomputeTrust(userId)` đọc lại dữ liệu gốc trong 180 ngày, ghi vào `user.trust`. Được gọi qua domain event và gọi trực tiếp lúc đặt thuê. | Mỗi lần tính tốn vài truy vấn aggregate. Đổi lại không bao giờ lệch, và khoảng 180 ngày luôn đúng. | **Đã chọn** |
| B. Không lưu, tính khi đọc | Không có trường `score`. | Danh sách Admin và màn kiểm duyệt không sắp xếp hay lọc theo điểm được. | Loại |
| C. Cộng/trừ vào bộ đếm | `$inc` các bộ đếm trên user. | Không xử lý được việc sự kiện cũ rơi ra khỏi khoảng 180 ngày, và dễ lệch khi lỗi giữa chừng. | Loại |

Điểm trung bình của tin dùng `$inc` (cộng dồn), vì đánh giá không sửa hay xóa được nên cộng dồn không lệch.

Phần Admin chọn theo hướng **(b) cho phép thuê có thời hạn**. Hai hướng còn lại là chỉ khóa tài khoản, hoặc chỉnh tay điểm.

## Thiết kế

### 1. Model `Review` (`models/review.model.ts`)

| Trường | Ghi chú |
|---|---|
| `orderType` | `'rental_order'` (sau này thêm `'purchase_order'`) |
| `orderId` | |
| `direction` | `'RENTER_TO_OWNER' \| 'OWNER_TO_RENTER'` (sau này thêm `'BUYER_TO_SELLER'`) |
| `reviewerId`, `revieweeId` | |
| `toyId` | Lưu cho cả hai chiều để truy vấn theo tin. |
| `userRating` | Số nguyên 1–5: điểm cho **người** được đánh giá. |
| `toyRating` | Số nguyên 1–5, **chỉ có** ở chiều `RENTER_TO_OWNER`: điểm cho đồ chơi. |
| `comment` | Không bắt buộc, cắt khoảng trắng hai đầu, tối đa 1000 ký tự. |
| `createdAt` | |

Index:

- `{ orderType, orderId, reviewerId }` unique: chặn đánh giá trùng, kể cả khi hai request đến cùng lúc. Lỗi duplicate key được trả về là `ALREADY_REVIEWED`.
- `{ revieweeId, createdAt: -1 }`: dùng để tính Trust Score và để liệt kê đánh giá của một người.
- `{ toyId, direction, createdAt: -1 }`: dùng để liệt kê đánh giá của một tin.

*Quyết định của mình:* chiều Renter → Owner có **hai** điểm sao, một cho đồ chơi và một cho Owner. Lý do: UC ghi "đánh giá cho đồ chơi và Owner", và đồ chơi tốt chưa chắc Owner giao đúng hẹn.

### 2. Gửi đánh giá

`POST /rentals/:id/reviews` (đã đăng nhập), body `{ userRating, toyRating?, comment? }`.

Thứ tự kiểm tra:

1. Đơn tồn tại và người gọi là Renter hoặc Owner của đơn. Nếu không: `404 RENTAL_NOT_FOUND`, giữ đúng quy ước hiện có cho người ngoài đơn.
2. `status === 'COMPLETED'`. Nếu không: `409 ORDER_NOT_COMPLETED`.
3. `now <= settlement.settledAt + reviewWindowDays`. Nếu không: `409 REVIEW_WINDOW_CLOSED`.
4. `toyRating` bắt buộc khi người gọi là Renter, và bị cấm khi người gọi là Owner. Sai thì trả `400 VALIDATION_ERROR`.
5. `comment` có thông tin liên hệ mức strong: `400 CONTACT_DETAILS_NOT_ALLOWED`. Dùng đúng mã lỗi của tin đăng.
6. Trong một transaction:
   - tạo `Review`;
   - nếu có `toyRating` thì chạy `$inc` trên `toy.rating.sum` và `toy.rating.count`.

   Đánh giá trùng: `409 ALREADY_REVIEWED`.
7. Sau khi commit:
   - publish event `REVIEW_CREATED`, handler sẽ gọi `recomputeTrust(revieweeId)`;
   - gửi thông báo cho người được đánh giá: "Bạn nhận được đánh giá mới cho đơn …".

`GET /rentals/:id/reviews` (chỉ hai bên của đơn) trả về:

- hai đánh giá (nếu có);
- `myReview`;
- `canReview`;
- `reviewDeadline`.

Frontend dùng các trường này để hiện hoặc ẩn nút "Đánh giá".

`GET /toys/:id/reviews` (công khai, phân trang): các đánh giá chiều `RENTER_TO_OWNER` của tin, gồm `toyRating`, `comment`, tên và avatar người đánh giá, ngày đánh giá.

`GET /users/:id/reviews` (công khai, phân trang): các đánh giá người đó **nhận được**, có lọc theo vai trò (`asOwner` / `asRenter`).

### 3. Điểm trung bình của tin

- Thêm vào `Toy`: `rating: { sum: Number, count: Number }`, mặc định `0/0`.
- Các DTO của catalog (danh sách và chi tiết) và DTO "tin của tôi" trả về `rating: { average, count }`:
  - `average = round(sum / count, 1)`;
  - `average` là `null` khi `count = 0`.

### 4. Trust Score

`TrustScoreService.recompute(userId, now)`. Mọi sự kiện được lọc trong `[now − 180 ngày, now]`:

- `reviews` = các đánh giá người đó **nhận được**, ở cả vai Owner lẫn Renter. Lấy `reviewCount` và `ratingAverage` từ `userRating`.
- `cancellations` = số đơn thuê mà người đó là Renter, chuyển sang `EXPIRED` với `notes: 'system:PAYMENT'` (đọc từ `OrderStatusHistory`).
  - Chỗ nối cho UC14: khi merge, cộng thêm các đơn `CANCELLED` có `changedBy` là chính người đó.
  - Phần này đặt trong một hàm riêng (`countFaultCancellations`) để chỉ phải sửa một chỗ.
- `disputesLost` = số dispute `resolved` mà người đó là `respondentId`, và `verdict` là `CLAIMANT_FAVORED` hoặc `PARTIAL`.
  - *Quyết định của mình:* bên khiếu nại thua (`RESPONDENT_FAVORED`) **không** bị trừ điểm, để không làm người dùng ngại khiếu nại.

Công thức:

```
nếu reviewCount < minReviewsForTrust:  score = null   (chưa đủ dữ liệu, không chặn)
ngược lại:
  score = clamp(round(20 × ratingAverage − 5 × cancellations − 10 × disputesLost), 0, 100)
```

Ghi vào `user.trust`:

```
trust: {
  score,                    // null khi chưa đủ đánh giá
  reviewCount, ratingAverage, cancellations, disputesLost,
  computedAt,
  review: { requestedAt, lastBlocked: { orderAttemptAt, toyId, depositAmount } },
  override: { allowedUntil, decidedBy, decidedAt },
  lastDecision: { decision: 'ALLOW' | 'KEEP_RESTRICTED', reason, scoreAtDecision, decidedBy, decidedAt },
}
```

Mức trừ 5 và 10 cùng khoảng 180 ngày là **hằng số trong code** (`constants/trust.ts`), không đưa ra cấu hình, để công thức trong báo cáo luôn khớp với code.

Khi nào tính lại:

- `REVIEW_CREATED`: tính cho người được đánh giá.
- `DISPUTE_RESOLVED`: tính cho cả hai bên. Event mới, publish sau khi `DisputeService.resolve` commit.
- `RENTAL_ORDER_EXPIRED` với `kind = 'PAYMENT'`: tính cho Renter. Event mới, publish trong `RentalSystemService.expire`.
- Lúc tạo đơn thuê: `assertCanRent` gọi `recompute` **trực tiếp** trước khi kiểm tra. Nhờ vậy, dù một event bị mất hay một sự kiện cũ vừa rơi khỏi khoảng 180 ngày, quyết định chặn vẫn dựa trên số liệu đúng.

### 5. Chặn đặt thuê (UC07)

Thay đoạn kiểm tra điểm hiện có trong `assertCanRent`. Vị trí giữ nguyên: sau khi kiểm tra toy, trước khi kiểm tra ngày.

```
trust = recompute(renterId)
restricted = trust.score !== null
          && trust.score < minTrustScore
          && (toy.depositPrice ?? 0) > trustDepositCap
          && !(trust.override.allowedUntil > now)
```

Khi `restricted`:

- **Tạo đơn** (`POST /rentals`):
  - Ghi `trust.review.lastBlocked`.
  - Ghi `trust.review.requestedAt = now` khi người đó **chưa có** trong hàng đợi **và** được phép vào lại theo luật ở mục 6. Người đã có trong hàng đợi thì giữ nguyên `requestedAt` để không mất vị trí.
  - Chỉ gửi thông báo cho Admin khi người đó **mới vào** hàng đợi.
  - Trả `403 RENTER_RESTRICTED`, message: "Điểm tin cậy chưa đủ để thuê món đồ có tiền cọc này. Yêu cầu đã được chuyển cho quản trị viên xem xét." Kèm `details: { score, minTrustScore, depositCap }`.
- **Báo giá** (`quote`): trả cùng lỗi nhưng **không** đưa vào hàng đợi.
  - *Quyết định của mình:* chỉ xem giá thì chưa phải là yêu cầu thuê.

Đây là **thay đổi hành vi**: trước đây Renter bị chặn mọi món khi điểm thấp, nay vẫn thuê được món có cọc ≤ mức cấu hình.

### 6. Danh sách Admin xem xét

Router `/admin/trust-reviews`, dùng `requireAdmin`.

- `GET /`: những người có `trust.review.requestedAt`, cũ nhất trước, phân trang. Mỗi dòng gồm:
  - tên, SĐT đã che (dùng `utils/privacy`);
  - `score` và các thành phần điểm;
  - lần bị chặn gần nhất (toy, tiền cọc, thời điểm);
  - `requestedAt`.
- `GET /:userId`: chi tiết, gồm:
  - các con số trên;
  - danh sách đánh giá nhận được, đơn hết hạn do lỗi và tranh chấp thua trong 180 ngày (mỗi loại tối đa 20 dòng);
  - `override` và `lastDecision`.
- `POST /:userId/decision`, body `{ decision: 'ALLOW' | 'KEEP_RESTRICTED', reason }`. `reason` bắt buộc, dài 10–500 ký tự.
  - Người đó không có trong hàng đợi: `409 TRUST_REVIEW_NOT_PENDING`.
  - `ALLOW`: `override.allowedUntil = now + trustOverrideDays`.
  - Cả hai lựa chọn đều:
    - xóa `review.requestedAt` và ghi `lastDecision`;
    - ghi audit log `trust.allow` hoặc `trust.keep_restricted` (target `USER`);
    - gửi thông báo cho người dùng.
  - Dùng update có điều kiện `requestedAt` còn tồn tại, để hai Admin bấm cùng lúc thì chỉ một người thành công.
- Lúc quyết định, hệ thống lưu `lastDecision.scoreAtDecision` (điểm tại thời điểm đó).
- **Khi nào được vào lại hàng đợi** (do người dùng quyết định, theo hướng 1):
  - Sau `KEEP_RESTRICTED`, một lần bị chặn chỉ đưa người đó vào lại hàng đợi khi `trust.score` lúc đó **khác** `lastDecision.scoreAtDecision`. Nếu điểm chưa đổi, người đó vẫn bị chặn (`403 RENTER_RESTRICTED`), hệ thống vẫn ghi `lastBlocked`, nhưng không gán `requestedAt` và không báo Admin.
  - Sau `ALLOW`, khi `override.allowedUntil` đã hết hạn, lần bị chặn tiếp theo đưa người đó vào lại hàng đợi ngay, không cần so điểm.
  - Người chưa từng được Admin xét thì vào hàng đợi ngay ở lần bị chặn đầu tiên.

### 7. Cấu hình mới

Thêm vào `RentalSettings`, `DEFAULT_RENTAL_SETTINGS` và danh sách key mà `getRentalSettings` đọc:

| Key | Mặc định |
|---|---|
| `rental.reviewWindowDays` | 14 |
| `rental.minReviewsForTrust` | 3 |
| `rental.trustDepositCap` | 500000 (VNĐ) |
| `rental.trustOverrideDays` | 30 |

`rental.minTrustScore` (30) giữ nguyên.

### 8. Tài liệu và test

- `server/docs/api/reviews.md` (mới).
- Bổ sung phần `RENTER_RESTRICTED` mới vào `server/docs/api/rentals.md`.
- Thêm OpenAPI cho các route mới, theo kiểu các file `*.openapi.ts` hiện có.
- Test dùng vitest với mongodb-memory-server, theo cách các file `tests/rental-*.test.ts` đang làm:
  - các luật gửi đánh giá: thời hạn, trùng, chiều, liên hệ, đánh giá đồng thời;
  - cộng dồn rating của toy;
  - công thức Trust Score: biên 0/100, chưa đủ đánh giá, sự kiện ngoài 180 ngày, ba loại verdict;
  - ma trận điều kiện chặn: điểm, cọc, số đánh giá, override còn hoặc hết hạn;
  - `quote` không đưa vào hàng đợi;
  - quyết định của Admin, kể cả khi hai Admin xử lý cùng lúc;
  - vào lại hàng đợi: sau KEEP_RESTRICTED khi điểm chưa đổi và khi điểm đã đổi, sau ALLOW đã hết hạn.

### 9. Các quyết định nhỏ (của mình, chốt sau khi reviewer đọc)

- Dispute được tính vào khoảng 180 ngày theo `resolution.resolvedAt`. Đơn hết hạn được tính theo `OrderStatusHistory.occurredAt`.
- Để biết Renter của một đơn hết hạn, join `OrderStatusHistory` (`newStatus: 'EXPIRED'`, `notes: 'system:PAYMENT'`) với `RentalOrder` theo `orderId` để lấy `renterId`.
- `recompute` ghi toàn bộ các trường điểm bằng một lệnh `$set`. Nếu hai lần tính chạy cùng lúc thì lần ghi sau thắng. Điều này chấp nhận được, vì cả hai lần đều tính từ dữ liệu gốc.
- `quote` cũng gọi `recompute` và ghi điểm mới. Việc này vô hại vì chỉ làm điểm mới hơn.
- Tin tạo trước thay đổi này không có trường `rating`. DTO coi trường thiếu là `0/0`, không cần job backfill.
- Một số test hiện có gán thẳng `trust.score`. Sau thay đổi này, những test đó phải tạo dữ liệu gốc (đánh giá) cho đủ điều kiện, hoặc stub `TrustScoreService`.

## Để builder tự quyết

- Tách service và repository thế nào, miễn theo `backend-architecture.md` (controller → service → repository, ports trong `interfaces/`).
- Gửi thông báo qua đường nào: nhánh này còn dùng `rental-order-notifier` và `admin-notify`. Nếu đã merge `develop` (có `notify()`) thì dùng `notify()`.
- Truy vấn aggregate cụ thể cho `recompute`.
- Tên và vị trí các event mới trong union `DomainEvent`.
