# UC17–UC19 – Khiếu nại đơn thuê (backend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người thuê hoặc Chủ đồ mở khiếu nại cho đơn thuê, bên kia phản hồi trong 72h, Admin ban hành phán quyết chia tiền escrow và đóng đơn.

**Architecture:** Module `DisputeService` riêng, gọi sang đơn thuê qua interface `DisputableOrders` (bản cài đặt `RentalDisputableOrders` kế thừa `RentalOrderCore` để dùng `transition`, `ledger`, `prepareSettleWallets`). Việc của khiếu nại (tạo/đóng `Dispute`) chạy trong transaction của đơn qua callback `inTransaction`. Route người dùng `/rentals/:id/disputes`, `/disputes`; route Admin `/admin/disputes`. Một interval job chuyển khiếu nại quá 72h sang `under_review`.

**Tech Stack:** Express + Mongoose (TypeScript), Vitest + supertest + MongoMemoryServer replica set.

**Spec:** `docs/superpowers/specs/2026-11-18-uc17-19-rental-disputes-design.md`

## Global Constraints

- Làm trên nhánh mới `feature/uc17-19-disputes` tách từ `develop`. **Không tự commit**: bước Commit chỉ ghi lệnh cho người dùng chạy.
- Chỉ đơn thuê (`orderType: 'rental_order'`). Không có frontend, không có script chuyển đổi dữ liệu.
- Response theo mẫu đang có: `{ success: true, data }`; lỗi qua `AppError(status, code, message, details?)`. Câu thông báo cho người dùng bằng tiếng Việt; tên trong code và comment bằng tiếng Anh, theo file đang sửa.
- Thời hạn: người thuê 24h tính từ `rentalStartedAt`; Chủ đồ trong timer `SETTLEMENT` (48h); phản hồi 72h. Đưa vào `RentalSettings`: `renterComplaintHours: 24`, `disputeResponseHours: 72`.
- Lý do: người thuê `DAMAGED_ON_RECEIPT | MISSING_PARTS | NOT_AS_DESCRIBED | OTHER`; Chủ đồ `DAMAGED_ON_RETURN | MISSING_PARTS | OTHER`.
- Mô tả khiếu nại 10–1000 ký tự, ảnh 1–10; phản hồi 10–1000 ký tự, ảnh 0–10; lý do phán quyết 30–500 ký tự (sau trim); `compensation` số nguyên ≥ 0.
- Mã lỗi mới: `400 COMPLAINT_WINDOW_CLOSED`, `409 DISPUTE_ALREADY_EXISTS`, `400 RESPONSE_WINDOW_CLOSED`, `409 DISPUTE_NOT_OPEN`, `409 DISPUTE_NOT_UNDER_REVIEW`, `400 COMPENSATION_TOO_HIGH` (`details: { max }`), `404 DISPUTE_NOT_FOUND`. Giữ `409 INVALID_RENTAL_TRANSITION`, `403 FORBIDDEN_RENTAL_ACTION`, `400 VALIDATION_ERROR`, `400 INVALID_IMAGE_UPLOAD`.
- `POST /rentals/:id/settle` với `DAMAGED` giữ nguyên response, lỗi và thông báo; `tests/rental-settle.test.ts` phải pass **không sửa**.
- Chia tiền (escrow luôn ra đúng `R + D`): Chủ đồ khiếu nại, trần `D − L`, `owner = R − F + L + X`, `platform = F`, `renter = D − L − X`. Người thuê khiếu nại, trần `R`, `F' = round(F × (R − X) / R)`, `renter = D + X`, `owner = R − X − F'`, `platform = F'`. Khoá bút toán `rental:<orderId>:dispute`.
- Verdict `CLAIMANT_FAVORED | RESPONDENT_FAVORED | PARTIAL`: `RESPONDENT_FAVORED` ⇒ `X = 0`; còn lại ⇒ `X > 0`, trừ khi trần = 0 (khi đó mọi verdict, `X = 0`).

## Review Focus

1. Hai yêu cầu mở khiếu nại cùng lúc cho một đơn: chỉ một cái thành công, cái kia `409`, không có ảnh mồ côi. → test ở Task 3.
2. Bên bị khiếu nại phản hồi đúng lúc job hết hạn chạy: khiếu nại chỉ chuyển trạng thái một lần, phản hồi hoặc được lưu, hoặc bị `409`, không ghi đè `responseMissed`. → test ở Task 5.
3. Admin bấm ban hành hai lần (hoặc hai Admin cùng lúc): chỉ một bút toán `rental:<id>:dispute`, lần sau `409`. → test ở Task 6.
4. Người thuê khiếu nại rồi đơn vẫn có timer nhắc trả/quá hạn: sau khi sang `DISPUTING` không còn timer nào chạy trên đơn (scheduler không đụng tới). → test ở Task 3.
5. Người ngoài đơn gọi `GET /disputes/:id` hoặc phản hồi: `404 DISPUTE_NOT_FOUND`, không lộ dữ liệu. → test ở Task 5.

---

### Task 1: Hàm chia tiền và cấu hình thời hạn

**Files:**
- Modify: `server/src/services/rental-pricing.ts`
- Modify: `server/src/types/rental-order.types.ts` (`RentalSettings`, `DEFAULT_RENTAL_SETTINGS`)
- Modify: `server/src/services/system-setting.service.ts` (danh sách `keys` của `getRentalSettings`)
- Test: `server/tests/rental-pricing.test.ts`

**Interfaces:**
- Produces:
  - `type ClaimantRole = 'renter' | 'owner'` (export từ `rental-pricing.ts`).
  - `interface DisputeAmounts { rentalFee: number; depositAmount: number; platformFee: number; lateFee: number }`.
  - `interface Payout { renter: number; owner: number; platform: number }`.
  - `disputeCompensationCap(amounts: DisputeAmounts, role: ClaimantRole): number`.
  - `disputePayout(amounts: DisputeAmounts, role: ClaimantRole, compensation: number): Payout` (ném `AppError(400, 'COMPENSATION_TOO_HIGH', …, { max })` khi vượt trần).
  - `disputeSettlementEntries(payout: Payout, totalEscrow: number, wallets: SettleWallets): LedgerEntry[]` (escrow `-(R + D)`, lọc dòng 0).
  - `RentalSettings.renterComplaintHours`, `RentalSettings.disputeResponseHours`.

- [ ] **Step 1: Viết test** trong `rental-pricing.test.ts`, `describe('dispute payout (UC19)')`, với `R = 100_000, D = 200_000, F = 10_000`:
  - Chủ đồ, `L = 0`: cap `200_000`; `X = 50_000` → `{ owner: 140_000, platform: 10_000, renter: 150_000 }`.
  - Chủ đồ, `L = 30_000`: cap `170_000`; `X = 170_000` → renter `0`; `X = 170_001` → ném `COMPENSATION_TOO_HIGH`, `details.max === 170_000`.
  - Chủ đồ, `L = D = 200_000`: cap `0`.
  - Người thuê: cap `100_000`; `X = 0` → `{ renter: 200_000, owner: 90_000, platform: 10_000 }`; `X = 40_000` → `F' = 6_000`, `{ renter: 240_000, owner: 54_000, platform: 6_000 }`; `X = 100_000` → `{ renter: 300_000, owner: 0, platform: 0 }`.
  - Mọi trường hợp: tổng payout `= R + D`, không số nào âm; `disputeSettlementEntries` có tổng `amount` bằng 0 và bỏ dòng 0.
- [ ] **Step 2: Chạy, thấy fail.** Run: `cd server && npx vitest run tests/rental-pricing.test.ts` → FAIL (hàm chưa có).
- [ ] **Step 3: Cài đặt** các hàm trên theo công thức ở Global Constraints. Thêm hai khoá settings (mặc định 24 và 72) vào type, `DEFAULT_RENTAL_SETTINGS` và mảng `keys`.
- [ ] **Step 4: Chạy lại** `npx vitest run tests/rental-pricing.test.ts tests/system-setting.test.ts` → PASS.
- [ ] **Step 5: Commit (người dùng chạy)**
  ```bash
  git add server/src/services/rental-pricing.ts server/src/types/rental-order.types.ts server/src/services/system-setting.service.ts server/tests/rental-pricing.test.ts
  git commit -m "feat(disputes): hàm chia tiền escrow theo phán quyết và cấu hình thời hạn khiếu nại"
  ```

### Task 2: Model `Dispute`, mã lý do và DTO

**Files:**
- Modify: `server/src/models/dispute.model.ts`
- Modify: `server/src/models/rental-order.model.ts` (thêm `disputeId?: Types.ObjectId` cấp đơn)
- Modify: `server/src/types/rental-order.types.ts` (`RentalOrderDto.disputeId?: string`), `server/src/services/rental-order.mapper.ts`
- Create: `server/src/constants/dispute.ts`
- Create: `server/src/services/dispute.mapper.ts`
- Test: `server/tests/dispute-model.test.ts`

**Interfaces:**
- Produces:
  - `constants/dispute.ts`: `RENTER_DISPUTE_REASONS`, `OWNER_DISPUTE_REASONS` (mảng `as const` theo Global Constraints), `DISPUTE_VERDICTS`, `type DisputeReason`, `type DisputeVerdict`, `type DisputeStatus = 'open' | 'under_review' | 'resolved' | 'closed'`.
  - `IDispute` thêm: `claimantRole: ClaimantRole`, `evidencePhotos: RentalPhoto[]`, `response?: { message: string; photos: RentalPhoto[]; respondedAt: Date }`, `reviewStartedAt?: Date`, `responseMissed?: boolean`, `resolution?: { verdict: DisputeVerdict; compensation: number; reason: string; resolvedAt: Date; payout: Payout }`.
  - Index: xoá `one_open_per_order`; thêm `one_per_order` unique `{ orderType: 1, orderId: 1 }` (không partial) và `review_queue` `{ status: 1, reviewStartedAt: 1 }`.
  - `dispute.mapper.ts`: `toDisputeDto(doc, viewerId: string): DisputeDto` — `DisputeDto = { id, code, orderType, orderId, claimantId, respondentId, claimantRole, reason, description, evidencePhotos, status, openedAt, responseDueAt?, response?, reviewStartedAt?, responseMissed?, resolution?: { verdict, compensation, reason, resolvedAt, payout: { renter, owner } } }` (người dùng không thấy `payout.platform`). `toAdminDisputeDto(doc)` trả đủ `payout`.

- [ ] **Step 1: Viết test** `dispute-model.test.ts` (dùng `startReplSet`/`resetDatabase`, gọi `Dispute.syncIndexes()` trong `beforeAll`):
  - `'keeps one dispute per order, even after it is resolved'`: tạo dispute `status: 'resolved'`, tạo dispute thứ hai cùng `orderType/orderId` → reject với `code === 11000`.
  - `'hides the platform share from the parties'`: `toDisputeDto` của doc có `resolution.payout = { renter: 1, owner: 2, platform: 3 }` → `resolution.payout` bằng `{ renter: 1, owner: 2 }`; `toAdminDisputeDto` giữ `platform: 3`.
  - `'maps the response deadline'`: `timer.dueAt` → `responseDueAt`.
- [ ] **Step 2: Chạy, thấy fail.** Run: `cd server && npx vitest run tests/dispute-model.test.ts` → FAIL.
- [ ] **Step 3: Cài đặt** model, hằng, mapper; mapper đơn thuê đưa `disputeId` cấp đơn vào DTO khi có.
- [ ] **Step 4: Chạy lại** `npx vitest run tests/dispute-model.test.ts tests/models.test.ts tests/rental-settle.test.ts` → PASS.
- [ ] **Step 5: Commit (người dùng chạy)**
  ```bash
  git add server/src/models server/src/constants/dispute.ts server/src/services/dispute.mapper.ts server/src/services/rental-order.mapper.ts server/src/types/rental-order.types.ts server/tests/dispute-model.test.ts
  git commit -m "feat(disputes): mở rộng model khiếu nại, mỗi đơn một khiếu nại"
  ```

### Task 3: Mở khiếu nại (UC17)

**Files:**
- Create: `server/src/interfaces/dispute.ports.ts`
- Create: `server/src/services/rental-disputable-orders.ts`
- Create: `server/src/services/dispute.service.ts`
- Create: `server/src/services/photo-upload.ts` (tách `uploadPhotos`/`withUploadedPhotos` khỏi `RentalOrderService`)
- Create: `server/src/services/admin-notify.ts` (tách `notifyAdmins` khỏi `RentalOrderService`)
- Create: `server/src/validations/dispute.validation.ts`, `server/src/controllers/dispute.controller.ts`, `server/src/routes/dispute.routes.ts`
- Modify: `server/src/services/rental-order.service.ts` (dùng hai helper mới), `server/src/routes/rental-order.routes.ts`, `server/src/routes/index.ts`, `server/src/container.ts`
- Test: `server/tests/dispute-open.test.ts`

**Interfaces:**
- Consumes: Task 1 (`ClaimantRole`, settings), Task 2 (model, hằng, `toDisputeDto`).
- Produces:
  - `photo-upload.ts`: `uploadPhotos(storage: RentalPhotoStorage, files: Express.Multer.File[], limits: { min: number; max: number }): Promise<ToyImage[]>`; `withUploadedPhotos<T>(storage, files, limits, work: (photos: ToyImage[]) => Promise<T>): Promise<T>`. Thông báo lỗi giữ đúng câu hiện tại khi `min = 1, max = 10`. Với `min = 0` và không có file thì trả `[]`.
  - `admin-notify.ts`: `notifyAdmins(notifier: RentalNotifier, userModel: Model<IUser>, title: string, body: string): Promise<void>` (nuốt lỗi như bản cũ).
  - `dispute.ports.ts`:
    ```ts
    interface OpenContext { claimantRole: ClaimantRole; claimantId: string; respondentId: string; orderCode: string }
    interface MarkDisputedParams { orderId: string; claimantRole: ClaimantRole; disputeId: Types.ObjectId; actorId: string; now: Date;
      evidence: { photos: ToyImage[]; description: string };
      inTransaction: (session: ClientSession) => Promise<void> }
    interface SettleDisputeParams { orderId: string; claimantRole: ClaimantRole; compensation: number; adminId: string; note: string;
      inTransaction: (session: ClientSession) => Promise<void> }
    interface DisputableOrders { orderType: 'rental_order'; assertCanOpen(actorId, orderId, now): Promise<OpenContext>;
      markDisputed(p: MarkDisputedParams): Promise<RentalOrderDto>; compensationCap(orderId, role): Promise<number>;
      settleDispute(p: SettleDisputeParams): Promise<Payout>; caseFile(orderId): Promise<OrderCaseFile> }
    ```
    (`OrderCaseFile` định nghĩa ở Task 6; ở task này bản cài đặt có thể ném `Error('not implemented')` cho `compensationCap`/`settleDispute`/`caseFile`.)
  - `RentalDisputableOrders extends RentalOrderCore implements DisputableOrders`:
    - `assertCanOpen`: không phải bên của đơn → `404 RENTAL_NOT_FOUND`; người thuê cần `status === 'IN_USE'` và `now < rentalStartedAt + renterComplaintHours`; Chủ đồ cần `status === 'RETURNING'` và timer `SETTLEMENT` còn hạn; sai trạng thái → `409 INVALID_RENTAL_TRANSITION`; quá hạn → `400 COMPLAINT_WINDOW_CLOSED`.
    - `markDisputed`: `transition` từ `IN_USE`/`RETURNING` sang `DISPUTING` với `filter` thời hạn tương ứng (`rentalStartedAt > now − 24h`, hoặc `beforeDeadline('SETTLEMENT')`), `set.disputeId`; với Chủ đồ còn `set.settlement = { result: 'DAMAGED', evidencePhotos, description, settledAt: now, disputeId }`.
  - `DisputeService` (deps: `orders: DisputableOrders`, `photos`, `notifier`, `clock`, `settings`, `userModel?`, `disputeModel?`):
    - `open(actor: RequestActor, orderId: string, input: OpenDisputeInput, files: Express.Multer.File[]): Promise<{ dispute: DisputeDto; order: RentalOrderDto }>` — `OpenDisputeInput = { reason: string; description: string }`. Thứ tự: `assertCanOpen` → lý do thuộc danh sách của vai trò (sai → `400 VALIDATION_ERROR`) → đã có dispute cho đơn → `409 DISPUTE_ALREADY_EXISTS` → `withUploadedPhotos(min 1, max 10)` → `markDisputed` với `inTransaction` tạo `Dispute` (`code` dạng `'DP' + …` như hiện tại, `status: 'open'`, `timer.dueAt = now + disputeResponseHours`). Lỗi 11000 → `409 DISPUTE_ALREADY_EXISTS`. Sau commit: báo bên bị khiếu nại (có hạn 72h) và Admin.
  - `validations/dispute.validation.ts`: `validateOpenDisputeInput(body): OpenDisputeInput` (mô tả 10–1000 sau trim).
  - Route: `POST /rentals/:id/disputes` (`authenticate, requireActor, rentalPhotoUpload`) → `201 { dispute, order }`.
  - Container: `disputeService` trong `AppContainer`, override được như các service khác; `buildRentalApp` không cần sửa.

- [ ] **Step 1: Viết test** `dispute-open.test.ts`, dựng đơn như `rental-settle.test.ts` (tạo, duyệt, trả tiền, giao, nhận lúc `2026-11-05T03:00:00Z`):
  - `'lets the renter complain within 24 hours of receiving'`: lúc `+23h` POST với `reason: 'DAMAGED_ON_RECEIPT'`, mô tả hợp lệ, 1 ảnh → `201`; `order.status === 'DISPUTING'`, `order.disputeId === dispute.id`, `order.timer` undefined; dispute `{ status: 'open', claimantRole: 'renter', claimantId: renterId, respondentId: ownerId }`, `responseDueAt` = lúc mở + 72h; notifier có tin cho `ownerId` và `adminId`.
  - `'closes the renter window after 24 hours'`: lúc `+24h` → `400 COMPLAINT_WINDOW_CLOSED`, đơn vẫn `IN_USE`, `photoStorage` không còn ảnh nào được giữ (đã xoá hoặc chưa tải).
  - `'lets the owner complain during the 48-hour inspection'`: sau khi trả đồ, Chủ đồ POST `reason: 'MISSING_PARTS'` → `201`, `order.settlement.result === 'DAMAGED'`; quá timer `SETTLEMENT` → `400 COMPLAINT_WINDOW_CLOSED`.
  - `'takes only the reasons of the claimant'`: người thuê gửi `DAMAGED_ON_RETURN` → `400 VALIDATION_ERROR`.
  - `'needs 1 to 10 photos and a 10–1000 character description'`: 0 ảnh → `400 INVALID_IMAGE_UPLOAD`; mô tả 9 ký tự → `400 VALIDATION_ERROR`.
  - `'refuses a second dispute for the same order'`: mở lần hai → `409 DISPUTE_ALREADY_EXISTS`.
  - `'opens only one of two concurrent complaints'` (Review Focus 1): `Promise.all` hai POST của người thuê → status sắp xếp là `[201, 409]`, `Dispute.countDocuments() === 1`, số ảnh còn giữ trong `photoStorage` bằng đúng số ảnh của dispute.
  - `'stops the rental timers once disputed'` (Review Focus 4): sau khi mở, `RentalOrder.findById` không có `timer`, và `rentalTimerService.runDue()` (lấy từ container của app hoặc dựng như `rental-timer.test.ts`) không đổi trạng thái đơn.
  - `'hides the order from outsiders'`: người lạ → `404 RENTAL_NOT_FOUND`.
- [ ] **Step 2: Chạy, thấy fail.** Run: `cd server && npx vitest run tests/dispute-open.test.ts` → FAIL (route chưa có).
- [ ] **Step 3: Tách helper** `photo-upload.ts`, `admin-notify.ts`; `RentalOrderService` dùng lại. Chạy `npx vitest run tests/rental-*.test.ts` → PASS trước khi đi tiếp.
- [ ] **Step 4: Cài đặt** port, `RentalDisputableOrders`, `DisputeService.open`, validation, controller, route, container.
- [ ] **Step 5: Chạy lại** `npx vitest run tests/dispute-open.test.ts tests/rental-settle.test.ts` → PASS.
- [ ] **Step 6: Commit (người dùng chạy)**
  ```bash
  git add server/src server/tests/dispute-open.test.ts
  git commit -m "feat(disputes): người thuê và chủ đồ mở khiếu nại đơn thuê (UC17)"
  ```

### Task 4: `settle` với `DAMAGED` đi qua luồng khiếu nại mới

**Files:**
- Modify: `server/src/services/rental-order.service.ts` (xoá đoạn tạo `Dispute` trong `settle`)
- Modify: `server/src/controllers/rental-order.controller.ts`, `server/src/routes/rental-order.routes.ts`, `server/src/container.ts`
- Test: `server/tests/rental-settle.test.ts` (không sửa), thêm `server/tests/dispute-open.test.ts`

**Interfaces:**
- Consumes: `DisputeService.open` (Task 3).
- Produces: `RentalOrderController` nhận thêm `disputes: DisputeService`; `settle` với `result === 'DAMAGED'` gọi `disputes.open(actor, orderId, { reason: input.reason ?? 'DAMAGED_ON_RETURN', description }, files)` và trả `data = order`. Lỗi `COMPLAINT_WINDOW_CLOSED` trên đường này đổi thành `AppError(409, 'INVALID_RENTAL_TRANSITION', 'Đã quá thời hạn thực hiện thao tác này.')`. Thông báo cho người thuê dùng lại đúng tiêu đề cũ "Đơn thuê có khiếu nại đồ chơi bị hỏng" khi `claimantRole === 'owner'`.

- [ ] **Step 1: Viết test** trong `dispute-open.test.ts`: `'opens the same dispute through the old settle endpoint'`: `POST /rentals/:id/settle` `result=DAMAGED` → `200`, `data.status === 'DISPUTING'`; dispute có `claimantRole: 'owner'`, `reason: 'DAMAGED_ON_RETURN'`, `timer.dueAt` đặt; `data.disputeId === data.settlement.disputeId`.
- [ ] **Step 2: Chạy, thấy fail.** Run: `npx vitest run tests/dispute-open.test.ts -t "old settle"` → FAIL (thiếu `claimantRole`/`timer`).
- [ ] **Step 3: Cài đặt** như Interfaces; `validateSettleRentalInput` nhận thêm `reason` tuỳ chọn.
- [ ] **Step 4: Chạy lại** `npx vitest run tests/rental-settle.test.ts tests/dispute-open.test.ts tests/rental-settlement-default.test.ts` → PASS, `rental-settle.test.ts` không đổi dòng nào (`git diff --stat server/tests/rental-settle.test.ts` rỗng).
- [ ] **Step 5: Commit (người dùng chạy)**
  ```bash
  git add server/src server/tests/dispute-open.test.ts
  git commit -m "refactor(rentals): báo hư hỏng khi quyết toán mở khiếu nại qua module khiếu nại"
  ```

### Task 5: Phản hồi, hết hạn 72h và xem khiếu nại (UC18)

**Files:**
- Modify: `server/src/services/dispute.service.ts`, `server/src/validations/dispute.validation.ts`, `server/src/controllers/dispute.controller.ts`, `server/src/routes/dispute.routes.ts`, `server/src/routes/index.ts`
- Create: `server/src/jobs/dispute-response-expiry.job.ts`
- Modify: `server/src/server.ts`
- Test: `server/tests/dispute-respond.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `respond(actor, disputeId, input: { message: string }, files): Promise<DisputeDto>`: không phải bên của khiếu nại → `404 DISPUTE_NOT_FOUND`; bên khiếu nại → `403 FORBIDDEN_RENTAL_ACTION`; `status !== 'open'` → `409 DISPUTE_NOT_OPEN`; quá `timer.dueAt` → `400 RESPONSE_WINDOW_CLOSED`. Ảnh `withUploadedPhotos(min 0, max 10)`. Cập nhật một câu `findOneAndUpdate({ _id, status: 'open', 'timer.dueAt': { $gt: now } }, { $set: { status: 'under_review', response, reviewStartedAt: now }, $unset: { timer: 1 } })`; không khớp → `409 DISPUTE_NOT_OPEN` (ảnh bị dọn). Báo bên khiếu nại và Admin.
  - `expireResponses(): Promise<{ moved: number }>`: với từng dispute `status: 'open'`, `timer.dueAt ≤ now`, cập nhật có điều kiện cùng filter sang `under_review`, `responseMissed: true`, `reviewStartedAt: now`; báo hai bên và Admin.
  - `getForParty(actor, disputeId): Promise<DisputeDto>`; `listMine(actor, query: { role?: 'claimant' | 'respondent'; status?: DisputeStatus; page; limit }): Promise<{ items: DisputeDto[]; total; page; limit }>` (mặc định `page 1`, `limit 20`, tối đa 50; sắp `openedAt` giảm dần).
  - Route `/disputes` (`authenticate, requireActor`): `GET /`, `GET /:id`, `POST /:id/response` (`rentalPhotoUpload`).
  - Job: `startDisputeResponseExpiryJob(service: DisputeService)` dùng `startIntervalJob('dispute-response-expiry', 60_000, …)`; `server.ts` khởi động khi `env.rentalSchedulerEnabled`, dừng khi shutdown.

- [ ] **Step 1: Viết test** `dispute-respond.test.ts` (mở khiếu nại của người thuê như Task 3):
  - `'lets the owner answer within 72 hours'`: Chủ đồ POST `message` 10+ ký tự kèm 1 ảnh → `200`, `status: 'under_review'`, `response.photos` dài 1, `reviewStartedAt` đặt; notifier có tin cho `renterId` và `adminId`. Không ảnh cũng `200`.
  - `'answers only once'`: lần hai → `409 DISPUTE_NOT_OPEN`.
  - `'refuses an answer after 72 hours'`: `clock` + 72h → `400 RESPONSE_WINDOW_CLOSED`.
  - `'does not let the claimant answer'`: người thuê → `403 FORBIDDEN_RENTAL_ACTION`.
  - `'moves a dispute nobody answered to review'`: `clock` + 72h, `disputeService.expireResponses()` → `{ moved: 1 }`, dispute `under_review`, `responseMissed: true`; gọi lần nữa → `{ moved: 0 }`.
  - `'answer and expiry race'` (Review Focus 2): đặt clock đúng `dueAt − 1ms`, chạy song song `respond` và `expireResponses` → dispute ở `under_review` đúng một lần; nếu phản hồi được lưu thì `responseMissed` không phải `true`.
  - `'shows a dispute only to its parties'` (Review Focus 5): người lạ `GET /disputes/:id` và `POST /disputes/:id/response` → `404 DISPUTE_NOT_FOUND`; hai bên `GET` → `200`; `GET /disputes?role=respondent` của Chủ đồ có 1 mục.
- [ ] **Step 2: Chạy, thấy fail.** Run: `cd server && npx vitest run tests/dispute-respond.test.ts` → FAIL.
- [ ] **Step 3: Cài đặt** như Interfaces.
- [ ] **Step 4: Chạy lại** `npx vitest run tests/dispute-respond.test.ts tests/dispute-open.test.ts` → PASS.
- [ ] **Step 5: Commit (người dùng chạy)**
  ```bash
  git add server/src server/tests/dispute-respond.test.ts
  git commit -m "feat(disputes): phản hồi khiếu nại trong 72 giờ và tự chuyển sang xem xét (UC18)"
  ```

### Task 6: Admin xem hồ sơ và ban hành phán quyết (UC19), tài liệu API

**Files:**
- Modify: `server/src/services/dispute.service.ts`, `server/src/services/rental-disputable-orders.ts`, `server/src/interfaces/dispute.ports.ts`, `server/src/validations/dispute.validation.ts`, `server/src/controllers/dispute.controller.ts`
- Create: `server/src/routes/dispute-admin.routes.ts`, `server/src/routes/dispute.openapi.ts`, `server/docs/api/disputes.md`
- Modify: `server/src/routes/index.ts`, `server/docs/api/rentals.md` (endpoint mới và `disputeId` của đơn)
- Test: `server/tests/dispute-resolve.test.ts`

**Interfaces:**
- Consumes: Task 1 (`disputeCompensationCap`, `disputePayout`, `disputeSettlementEntries`), Task 3–5.
- Produces:
  - `OrderCaseFile = { order: RentalOrderDto; history: RentalHistoryEntryDto[]; amounts: DisputeAmounts }` (ảnh giao/nhận/trả có sẵn trong `order.handover`, `order.returnInfo`).
  - `RentalDisputableOrders.compensationCap(orderId, role)` = `disputeCompensationCap` trên số tiền của đơn (`L = returnInfo.lateFee ?? 0`).
  - `RentalDisputableOrders.settleDispute(p)`: `prepareSettleWallets` **trước** transaction; `transition` `DISPUTING → COMPLETED`, `changedBy: adminId`, `note`, `inTransaction`: `ledger.post('rental:<id>:dispute', { kind: 'rental_order', id }, disputeSettlementEntries(...), session, 'Quyết toán theo phán quyết khiếu nại')` rồi `p.inTransaction(session)`. Trả `Payout`.
  - `DisputeService.adminList(query: { status?: DisputeStatus; page; limit }): Promise<{ items: AdminDisputeDto[]; total; page; limit }>` — mặc định `status: 'under_review'`, sắp `reviewStartedAt` tăng dần (khi lọc trạng thái khác thì `openedAt` giảm dần).
  - `DisputeService.adminCaseFile(disputeId): Promise<AdminDisputeCaseDto>` = `{ dispute: AdminDisputeDto; claimant: PartyDto; respondent: PartyDto; caseFile: OrderCaseFile; compensationCap: number; conversation: null; aiAssessment: null }`, `PartyDto = { id, fullName, avatar?, trustScore?, verified }` (giống `renter` trong `RentalOrderDetailDto`).
  - `DisputeService.resolve(admin: RequestActor, disputeId, input: ResolveDisputeInput): Promise<AdminDisputeDto>` — `ResolveDisputeInput = { verdict: DisputeVerdict; compensation: number; reason: string }`. `status !== 'under_review'` → `409 DISPUTE_NOT_UNDER_REVIEW`; kiểm tra trần (`COMPENSATION_TOO_HIGH`) và quy tắc verdict ↔ X (`VALIDATION_ERROR`) trước transaction; `settleDispute` với `inTransaction` = `updateOne({ _id, status: 'under_review' }, { $set: { status: 'resolved', resolution, resolvedBy } }, { session })`, `matchedCount === 0` → ném `409 DISPUTE_NOT_UNDER_REVIEW` (transaction huỷ, không có bút toán). Báo hai bên kết quả và số tiền mỗi bên nhận.
  - `validateResolveDisputeInput(body)`, `validateAdminDisputeListQuery(query)`.
  - Route `/admin/disputes` (`authenticate` + `requireAdmin`): `GET /`, `GET /:id`, `POST /:id/resolve`.

- [ ] **Step 1: Viết test** `dispute-resolve.test.ts` (đơn `R = 100_000, D = 200_000, F = 10_000` như fixtures; ghi `sumBalances` trước):
  - `'pays the owner from the deposit'`: Chủ đồ khiếu nại lúc kiểm tra, người thuê phản hồi, Admin `{ verdict: 'PARTIAL', compensation: 50_000, reason: 30+ ký tự }` → `200`; ví owner `+140_000`, renter `+150_000`, platform `+10_000`, escrow về số dư trước khi trả tiền; đơn `COMPLETED`; `GET /rentals/:id/history` có dòng `DISPUTING → COMPLETED`; `sumBalances` không đổi.
  - `'refunds the renter from the rental fee'`: người thuê khiếu nại, hết 72h, `expireResponses`, Admin `{ verdict: 'CLAIMANT_FAVORED', compensation: 40_000 }` → renter `+240_000`, owner `+54_000`, platform `+6_000`.
  - `'caps the compensation'`: `compensation: 200_001` (Chủ đồ) → `400 COMPENSATION_TOO_HIGH`, `details.max === 200_000`; dispute vẫn `under_review`.
  - `'checks the verdict against the amount'`: `RESPONDENT_FAVORED` + `X = 1` → `400 VALIDATION_ERROR`; `PARTIAL` + `X = 0` → `400`.
  - `'takes a reason of 30 to 500 characters'`: 29 và 501 ký tự → `400 VALIDATION_ERROR`.
  - `'never changes a verdict'` (Review Focus 3): `Promise.all` hai lần resolve → status sắp xếp `[200, 409]`; `WalletTransaction.countDocuments({ postingKey: 'rental:<id>:dispute' })` bằng số dòng của một lần; resolve lần ba → `409 DISPUTE_NOT_UNDER_REVIEW`.
  - `'resolves only disputes under review'`: dispute `open` → `409 DISPUTE_NOT_UNDER_REVIEW`.
  - `'shows the case file to the Admin only'`: Admin `GET /admin/disputes/:id` có `caseFile.order.handover.ownerPhotos`, `caseFile.history` không rỗng, `compensationCap`, `conversation: null`, `aiAssessment: null`; user thường → `403`. `GET /admin/disputes` mặc định chỉ có khiếu nại `under_review`.
- [ ] **Step 2: Chạy, thấy fail.** Run: `cd server && npx vitest run tests/dispute-resolve.test.ts` → FAIL.
- [ ] **Step 3: Cài đặt** như Interfaces.
- [ ] **Step 4: Tài liệu.** `dispute.openapi.ts` theo mẫu `toy-moderation.openapi.ts` cho cả route người dùng và Admin; `docs/api/disputes.md` liệt kê endpoint, body, mã lỗi, công thức chia tiền; `rentals.md` thêm `POST /rentals/:id/disputes` và `disputeId`. Ghi trong `disputes.md` việc xoá index `one_open_per_order` trên Atlas trước khi triển khai.
- [ ] **Step 5: Kiểm tra toàn bộ server.** Run: `cd server && npm run typecheck && npm run lint && npm test` → không lỗi type/lint; mọi test PASS (trừ lỗi môi trường đã biết `tests/auth-session-tokens.test.ts`).
- [ ] **Step 6: Commit (người dùng chạy)**
  ```bash
  git add server
  git commit -m "feat(disputes): admin xem hồ sơ và ban hành phán quyết chia tiền (UC19)"
  ```
