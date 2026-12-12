# UC17–UC19 – Khiếu nại đơn thuê (backend) – Thiết kế

## Mục đích

Để demo đủ ba use case khiếu nại khi bảo vệ đồ án:

- **UC17 Gửi khiếu nại:** một bên của đơn chọn lý do, viết mô tả, gửi ảnh bằng chứng. Hệ thống kiểm tra thời hạn, mỗi đơn chỉ có một khiếu nại, tiền của đơn bị giữ lại và đơn chuyển sang Đang tranh chấp.
- **UC18 Phản hồi khiếu nại:** bên còn lại gửi giải thích kèm ảnh trong 72h. Khiếu nại chuyển sang Đang xem xét và Admin được báo.
- **UC19 Admin phân xử:** Admin xem hồ sơ, nhập kết luận, mức bồi thường và lý do. Tiền đang giữ được chia, đơn thành Hoàn tất, và phán quyết không sửa được sau khi ban hành.

Làm cho **đơn thuê trước**. Đơn mua chưa có luồng nào (chỉ có model `PurchaseOrder`), nên chỉ chừa chỗ để gắn vào sau.

## Hiện trạng

- `models/dispute.model.ts` đã có: `code`, `orderType`, `orderId`, `claimantId`, `respondentId`, `reason`, `description`, `status` (`open | under_review | resolved | closed`), `openedAt`, `timer.dueAt`, `resolvedBy`. Index `one_open_per_order` chỉ chặn trùng khi khiếu nại đang `open`.
- Đơn thuê có trạng thái `DISPUTING`. Luồng duy nhất dẫn tới nó là `RentalOrderService.settle` với `result: 'DAMAGED'`: Chủ đồ báo hư hỏng trong hạn kiểm tra 48h (`SETTLEMENT`, GB-22), hệ thống tạo `Dispute` với lý do cố định `DAMAGED_ON_RETURN` và ghi `settlement.disputeId`. Sau đó không có bước nào: không ai phản hồi, không ai phân xử, tiền nằm mãi trong escrow.
- Tiền: khi thanh toán, toàn bộ `rentalFee + depositAmount` vào ví `escrow` (`rental:<id>:pay`). Quyết toán bình thường dùng `settlementEntries` (`services/rental-pricing.ts`) để chia escrow cho Chủ đồ, nền tảng và người thuê. Vì vậy "đóng băng tiền" chỉ có nghĩa là **chưa quyết toán**, không cần bút toán riêng.
- Ảnh của đơn thuê được tải lên qua multer (`rentalPhotoUpload`, field `photos`), không qua chữ ký upload trực tiếp.
- Lịch sử trạng thái nằm ở `OrderStatusHistory` (`GET /rentals/:id/history`).
- Chat: chỉ có model `Conversation`/`Message`, chưa có service. Kết quả AI: `AiRequest` không gắn với đơn nào.
- Frontend đang gọi `POST /rentals/:id/settle` với `DAMAGED` (`rental-settle-panel.tsx`).

## Mục tiêu

1. Người thuê khiếu nại trong 24h sau khi nhận đồ. Chủ đồ khiếu nại trong hạn kiểm tra 48h sau khi người thuê trả đồ.
2. Mỗi đơn có tối đa một khiếu nại, kể cả sau khi khiếu nại đó đã xong.
3. Bên bị khiếu nại phản hồi một lần trong 72h. Hết hạn mà chưa phản hồi thì khiếu nại vẫn tự chuyển sang Đang xem xét.
4. Admin xem danh sách và hồ sơ khiếu nại, rồi ban hành phán quyết một lần. Tiền escrow được chia theo phán quyết trong cùng transaction với việc chuyển đơn sang `COMPLETED`.
5. Mỗi bước đều có thông báo cho các bên liên quan.

## Không làm

- Đơn mua: chỉ chừa interface, chưa cài đặt.
- Frontend: không làm trong bản thiết kế này, trừ việc `settle` với `DAMAGED` vẫn chạy như cũ.
- Chat và kết quả AI: hồ sơ trả `conversation: null`, `aiAssessment: null`. Không làm giả dữ liệu.
- Không cho rút khiếu nại, không cho phản hồi nhiều lần, không cho kháng cáo.
- Không theo dõi việc trả đồ sau phán quyết khi người thuê là bên khiếu nại (xem cách A bên dưới).

## Điều không được xảy ra

- Tiền bị chia hai lần, hoặc tổng các bút toán chia khác 0, hoặc một ví nhận số âm.
- Phán quyết đã ban hành bị sửa, bị ban hành lần hai, hoặc khiếu nại thứ hai được mở cho cùng đơn.
- Người ngoài đơn xem được hồ sơ khiếu nại, hoặc một bên phản hồi thay bên kia.
- Ảnh đã tải lên mà khiếu nại không được tạo thì ảnh bị bỏ rơi (phải dọn ảnh giống `withUploadedPhotos`).

## Các cách đã cân nhắc

1. **Module khiếu nại riêng, gọi sang đơn thuê qua một interface (đã chọn).** `DisputeService` lo quy tắc khiếu nại. Mọi việc liên quan đến đơn (thời hạn, chuyển trạng thái, chia tiền) đi qua interface `DisputableOrders`, đơn thuê có một bản cài đặt. Khi làm đơn mua chỉ cần thêm bản cài đặt thứ hai. Đổi lại phải viết thêm interface và vài file.
2. **Nhét vào `RentalOrderService`.** Nhanh nhất, nhưng file đã khoảng 800 dòng, và khi làm đơn mua sẽ phải chép lại gần hết.
3. **Engine tổng quát có bảng đăng ký theo loại đơn.** Thừa khi mới có một loại đơn.

Người dùng chọn cách 1.

## Quyết định của người dùng

- Làm cho đơn thuê trước, mục tiêu là demo đủ UC17–19.
- **Cách A cho khiếu nại của người thuê:** người thuê luôn nhận lại đủ cọc. Bồi thường là phần tiền thuê được hoàn, tối đa bằng tiền thuê, phần còn lại về Chủ đồ. Đơn đóng thẳng thành `COMPLETED` sau phán quyết. Việc trả đồ về cho Chủ đồ là việc hai bên tự lo ngoài hệ thống.
- Với khiếu nại của Chủ đồ: bồi thường lấy từ cọc, tối đa bằng cọc (spec "≤ cọc").
- Tổ chức code theo cách 1.

## Thiết kế

### Thời hạn mở khiếu nại

| Bên khiếu nại | Trạng thái đơn | Mốc tính | Hạn |
|---|---|---|---|
| Người thuê (`renter`) | `IN_USE` | `rentalStartedAt` (có cả khi người thuê bấm nhận lẫn khi hệ thống tự xác nhận; `handover.receivedAt` thì không có khi tự xác nhận) | 24h |
| Chủ đồ (`owner`) | `RETURNING` | timer `SETTLEMENT` đang chạy (48h, GB-22) | `timer.dueAt` |

Quá hạn: `400 COMPLAINT_WINDOW_CLOSED`. Sai trạng thái: `409 INVALID_RENTAL_TRANSITION` (giữ mã đang dùng). Thời hạn 24h và 72h đưa vào `RentalSettings` (`renterComplaintHours: 24`, `disputeResponseHours: 72`), cạnh `settlementHours`.

### Lý do

Danh sách cố định theo bên khiếu nại, gửi dạng mã:

- Người thuê: `DAMAGED_ON_RECEIPT` (hỏng sẵn khi nhận), `MISSING_PARTS`, `NOT_AS_DESCRIBED`, `OTHER`.
- Chủ đồ: `DAMAGED_ON_RETURN`, `MISSING_PARTS`, `OTHER`.

Lý do không thuộc danh sách của bên đó: `400 VALIDATION_ERROR`. Mô tả 10–1000 ký tự (giống `settle` với `DAMAGED`). Ảnh bằng chứng 1–10 ảnh, bắt buộc.

### Vòng đời khiếu nại

```
open ──(bên kia phản hồi | hết 72h)──> under_review ──(Admin ban hành)──> resolved
```

- `open`: `timer.dueAt = openedAt + 72h`.
- `under_review`: bỏ `timer`, ghi `reviewStartedAt`, báo cho mọi Admin. Nếu chuyển do hết hạn thì ghi `responseMissed: true`.
- `resolved`: có `resolution`, không đổi được nữa. Trạng thái `closed` của model giữ nguyên nhưng không dùng.

Đơn thuê: `IN_USE` hoặc `RETURNING` → `DISPUTING` khi mở khiếu nại, rồi `DISPUTING` → `COMPLETED` khi ban hành phán quyết. Chuyển sang `DISPUTING` thì timer của đơn bị bỏ (hàm `transition` đã tự làm), nên nhắc trả đồ, nhắc quá hạn và tự quyết toán đều dừng.

### Model `Dispute` (mở rộng)

Thêm:

- `claimantRole: 'renter' | 'owner'`
- `evidencePhotos: RentalPhoto[]`
- `response?: { message: string; photos: RentalPhoto[]; respondedAt: Date }`
- `reviewStartedAt?: Date`, `responseMissed?: boolean`
- `resolution?: { verdict: 'CLAIMANT_FAVORED' | 'RESPONDENT_FAVORED' | 'PARTIAL'; compensation: number; reason: string; resolvedAt: Date; payout: { renter: number; owner: number; platform: number } }`
- Giữ `resolvedBy`.

Index: thay `one_open_per_order` bằng `one_per_order` unique trên `{ orderType, orderId }` **không có** `partialFilterExpression`. Index cũ trên Atlas phải xoá tay (hoặc bằng script) trước khi index mới được tạo. Ghi việc này vào ghi chú triển khai. Thêm index `{ status: 1, reviewStartedAt: 1 }` cho hàng đợi của Admin.

Mở trùng: kiểm tra trước để trả `409 DISPUTE_ALREADY_EXISTS`. Lỗi duplicate key (11000) do hai yêu cầu chạy song song cũng quy về mã này.

### Chia tiền khi phán quyết

Ký hiệu: `R` tiền thuê, `D` cọc, `F` phí nền tảng, `L` phí trễ hạn (chỉ có khi đơn đã ở `RETURNING`), `X` bồi thường do Admin nhập (số nguyên VND, ≥ 0). Escrow luôn trả ra đúng `R + D`.

**Chủ đồ khiếu nại** (bồi thường từ cọc, trả cho Chủ đồ):

- Trần: `X ≤ D − L` (cọc còn lại sau khi trừ phí trễ hạn; spec ghi "≤ cọc", trừ `L` để ví người thuê không bị âm).
- `owner = R − F + L + X`, `platform = F`, `renter = D − L − X`.

**Người thuê khiếu nại** (cách A, bồi thường là tiền thuê được hoàn):

- Trần: `X ≤ R`.
- Phí nền tảng chỉ tính trên phần Chủ đồ giữ lại: `F' = round(F × (R − X) / R)`.
- `renter = D + X`, `owner = R − X − F'`, `platform = F'`.

`X > trần`: `400 COMPENSATION_TOO_HIGH`, `details: { max }`. Bút toán dùng `ledger.post` với khoá `rental:<orderId>:dispute`, reference `rental_order`, lọc bỏ dòng 0 như `settlementEntries`. Hàm tính là hàm thuần trong `rental-pricing.ts` (`disputeSettlementEntries`) để test riêng.

`verdict` chỉ để hiển thị và thống kê, không quyết định số tiền. Ràng buộc nhất quán: `RESPONDENT_FAVORED` thì `X = 0`; `CLAIMANT_FAVORED` hoặc `PARTIAL` thì `X > 0`, **trừ khi trần bằng 0** (phí trễ hạn đã ăn hết cọc): khi đó mọi `verdict` đều được, `X` buộc bằng 0. Chủ đồ vẫn mở được khiếu nại khi trần bằng 0, để có phán quyết ghi nhận. *(Quyết định của người viết, theo góp ý của reviewer.)* Vi phạm: `400 VALIDATION_ERROR`.

Lý do phán quyết: 30–500 ký tự sau khi trim.

### Interface `DisputableOrders` (`interfaces/dispute.ports.ts`)

```ts
interface DisputableOrders {
  orderType: 'rental_order';               // sau này thêm 'purchase_order'
  /** Đọc đơn, xác định vai trò của actor, kiểm tra trạng thái và thời hạn; ném lỗi nếu không được mở. */
  assertCanOpen(actorId: string, orderId: string, now: Date): Promise<OpenContext>;
  /** Chuyển đơn sang DISPUTING; `inTransaction` (tạo Dispute) chạy trong cùng transaction. */
  markDisputed(params: MarkDisputedParams): Promise<DisputedOrder>;
  /** Trần bồi thường theo vai trò bên khiếu nại. */
  compensationCap(orderId: string, claimantRole: ClaimantRole): Promise<number>;
  /** Chia escrow theo X, chuyển đơn sang COMPLETED; `inTransaction` (đóng Dispute) chạy cùng transaction. */
  settleDispute(params: SettleDisputeParams): Promise<Payout>;
  /** Dữ liệu cho hồ sơ Admin: ảnh giao/nhận/trả, timeline, số tiền của đơn. */
  caseFile(orderId: string): Promise<OrderCaseFile>;
}
```

`RentalOrderCore.transition` tự mở transaction, nên module khiếu nại không truyền `session` vào mà đưa việc của mình (tạo hoặc đóng `Dispute`) qua callback `inTransaction`, giống cách `settle` đang tạo `Dispute` hiện nay.

Bản cài đặt `RentalDisputableOrders` kế thừa hoặc dùng `RentalOrderCore` để có `transition`, `ledger`, `prepareSettleWallets`. Đơn thuê có thêm trường `disputeId` ở cấp đơn (và trong DTO), ghi cho mọi khiếu nại. Lý do: mapper chỉ trả `settlement` khi có `settledAt`, nên khiếu nại của người thuê (chưa quyết toán) không thể gắn vào `settlement`. Khiếu nại của Chủ đồ vẫn ghi thêm `settlement` như cũ (`result: 'DAMAGED'`, `disputeId`, …).

### `DisputeService`

- `open(actor, orderType, orderId, input, files)`: kiểm tra input, gọi `assertCanOpen`, kiểm tra trùng, tải ảnh lên (dọn ảnh nếu lỗi), rồi trong một transaction tạo `Dispute` và gọi `markDisputed`. Báo cho bên bị khiếu nại (kèm hạn 72h) và cho Admin.
- `respond(actor, disputeId, input, files)`: chỉ `respondentId`, chỉ khi `open` và chưa quá `timer.dueAt`. Thông điệp 10–1000 ký tự, ảnh 0–10. Cập nhật có điều kiện `status: 'open'` trong câu update (chống chạy đồng thời với job hết hạn). Báo cho bên khiếu nại và Admin. Quá hạn: `400 RESPONSE_WINDOW_CLOSED`; đã phản hồi hoặc không còn `open`: `409 DISPUTE_NOT_OPEN`.
- `expireResponses(now)`: chạy từ job, chuyển các khiếu nại `open` có `timer.dueAt ≤ now` sang `under_review` với `responseMissed: true`, rồi báo cho hai bên và Admin.
- `getForParty(actor, disputeId)`: hai bên xem khiếu nại của mình (không có `payout` chi tiết của nền tảng).
- `listMine(actor, query)`: khiếu nại mình là bên khiếu nại hoặc bị khiếu nại.
- `adminList(query)`: lọc theo `status`, mặc định `under_review`, sắp theo `reviewStartedAt` tăng dần, có phân trang.
- `adminCaseFile(disputeId)`: khiếu nại, phản hồi, hai bên (tên, ảnh đại diện, điểm tin cậy), `caseFile` của đơn, trần bồi thường, `conversation: null`, `aiAssessment: null`.
- `resolve(admin, disputeId, input)`: chỉ khi `under_review`. Trong một transaction: cập nhật có điều kiện `status: 'under_review'` sang `resolved` kèm `resolution` và `resolvedBy`, rồi gọi `settleDispute`. Báo kết quả cho hai bên. Ban hành lần hai: `409 DISPUTE_NOT_UNDER_REVIEW`.

### Endpoint

Người dùng (mount `/api/v1`, `authenticate`, `requireActor`):

- `POST /rentals/:id/disputes`: multipart `reason`, `description`, `photos[]`. Trả `201` kèm dispute.
- `GET /disputes`: danh sách của tôi, `?role=claimant|respondent&status=`.
- `GET /disputes/:id`
- `POST /disputes/:id/response`: multipart `message`, `photos[]`.

Admin (mount `/api/v1/admin/disputes`, `requireAdmin`):

- `GET /admin/disputes`
- `GET /admin/disputes/:id`: hồ sơ đầy đủ.
- `POST /admin/disputes/:id/resolve`: JSON `{ verdict, compensation, reason }`.

`POST /rentals/:id/settle` với `DAMAGED` vẫn giữ để frontend chạy được, nhưng gọi `DisputeService.open` với lý do `DAMAGED_ON_RETURN` (hoặc `reason` nếu client gửi), thay cho đoạn code tạo `Dispute` hiện tại. **Response và lỗi giữ đúng như cũ** *(quyết định của người viết)*: trên đường này `markDisputed` vẫn ghi `settlement = { result: 'DAMAGED', evidencePhotos, description, settledAt: lúc mở, disputeId }` lên đơn như hiện tại, và quá hạn vẫn trả `409 INVALID_RENTAL_TRANSITION` (route `settle` đổi `COMPLAINT_WINDOW_CLOSED` thành mã cũ). Test `tests/rental-settle.test.ts` và `rental-settle-panel.tsx` không phải sửa. Khi khiếu nại mở qua `POST /rentals/:id/disputes`, ảnh vẫn lưu trên `Dispute`; với khiếu nại của Chủ đồ thì cũng chép `evidencePhotos`/`description` lên `settlement` giống trên, để frontend hiện thống nhất. Phán quyết không đổi `settlement.settledAt`.

Có file `dispute.openapi.ts` theo kiểu `toy-moderation.openapi.ts`, và cập nhật tài liệu trong `server/docs/api/`.

### Job

`dispute-response-expiry.job.ts` dùng `startIntervalJob` (mỗi phút), gọi `DisputeService.expireResponses`. Đăng ký cùng chỗ với `donation-expiry.job.ts`.

### Thông báo

Dùng notifier đang có của đơn thuê (`notifier.notify`) và cách báo cho Admin như `notifyAdmins`. Nội dung tiếng Việt, mỗi tin có mã đơn.

## Kiểm thử

Theo kiểu `tests/rental-*.test.ts` (Vitest + MongoMemoryServer, clock giả):

- Hàm chia tiền: cả hai vai trò, `X = 0`, `X = trần`, `X > trần`, có `L`; tổng bút toán luôn 0 và không ví nào âm.
- Mở khiếu nại: người thuê đúng hạn, quá 24h, sai trạng thái; Chủ đồ trong và ngoài 48h; người ngoài đơn bị `403`/`404`; lý do sai bên; thiếu ảnh; mở lần hai (cả sau khi `resolved`).
- `settle` với `DAMAGED` vẫn trả như cũ và tạo khiếu nại qua đường mới.
- Phản hồi: đúng người và đúng hạn; quá 72h; phản hồi lần hai; bên khiếu nại tự phản hồi.
- Job hết hạn chuyển đúng khiếu nại; không đụng khiếu nại đã phản hồi.
- Phán quyết: số dư các ví đúng sau khi chia, đơn `COMPLETED`, lịch sử có dòng `DISPUTING → COMPLETED`; ban hành lần hai bị `409`; lý do ngắn hơn 30 hoặc dài hơn 500 ký tự; `verdict` không khớp `X`; người không phải Admin bị `403`.

## Để lại cho builder

Tên file, tên lớp và câu chữ thông báo; cách chia nhỏ controller và validation theo mẫu các route đang có; nội dung chính xác của `OrderCaseFile`, miễn là có đủ ảnh giao/nhận/trả, ghi chú trả đồ, timeline và số tiền của đơn.

## Ghi chú triển khai

- Làm trên một nhánh mới tách từ `develop`, ví dụ `feature/uc17-19-disputes`.
- Không tự commit; các bước commit chỉ ghi lệnh để người dùng chạy.
- Xoá index `one_open_per_order` trên Atlas trước khi chạy bản mới.
- Không có dữ liệu khiếu nại cũ (đơn `DISPUTING`) trong database, nên không cần script chuyển đổi dữ liệu (người dùng xác nhận).
