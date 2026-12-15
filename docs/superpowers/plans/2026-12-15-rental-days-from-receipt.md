# Thuê theo số ngày, tính từ lúc nhận đồ — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người thuê chỉ chọn số ngày; ngày bắt đầu/kết thúc của đơn được ghi lúc nhận đồ; mỗi món đồ chơi chỉ có một đơn hoạt động.

**Architecture:** `period` của `RentalOrder` thành tuỳ chọn: đơn mới không có `period` tới lúc nhận đồ, đơn cũ (đã có `period` từ lúc tạo) giữ nguyên cách tính. Kiểm tra trùng lịch thay bằng "có đơn không kết thúc trên món này không". Thêm setting `shipHours` và field `shipDueAt` để thay quy tắc huỷ theo ngày bắt đầu.

**Tech Stack:** Express 5 + TypeScript + Mongoose (server), React 19 + antd + TanStack Query (frontend), vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-rental-days-from-receipt-design.md`

## Global Constraints

- Số ngày thuê: số nguyên từ `MIN_RENTAL_DAYS` (2) đến `settings.maxDays` (mặc định 30).
- Ngày lịch theo giờ VN: ngày nhận là ngày 1, `endDate = startDate + days − 1` (dùng `vnToday`).
- `shipHours` mặc định 48, key `rental.shipHours`, là một trường policy được chụp vào đơn (GB-38) như các hạn giờ khác.
- Đơn cũ (có `period` khi tạo) không bị đổi `period`, hạn thanh toán vẫn bị cắt ở `endOfStartDay`, quy tắc huỷ cũ theo `startOfRental` vẫn áp dụng.
- Lỗi khi món đang có đơn hoạt động: `409 TOY_CURRENTLY_RENTED`, message `Đồ chơi đang được thuê, vui lòng quay lại sau.`
- Văn bản hiển thị, message lỗi, tên test viết tiếng Việt. Không tự commit: mỗi bước "Commit" là đưa lệnh cho người dùng.
- Không đụng tới setting `bookingWindowDays` (để nguyên, không còn dùng cho đơn thuê).

## Review Focus

1. Hai người thuê gửi yêu cầu cùng lúc cho một món → chỉ một đơn được tạo, người kia nhận 409 (Task 3).
2. Nhận đồ lúc 23:30 giờ VN (16:30 UTC) → `startDate` là ngày VN đó, không lệch sang ngày UTC (Task 1, Task 4).
3. Đơn cũ có `period` từ lúc tạo được nhận đồ → `period` giữ nguyên, phí trễ tính theo `endDate` cũ (Task 4).
4. Tự xác nhận nhận hàng (hết `receiptAutoConfirmHours`) cũng ghi `period` cho đơn mới (Task 4).
5. `days` là chuỗi `"3"`, số lẻ `2.5`, `1`, `31`, thiếu → 400 (Task 3).

---

### Task 1: Logic thời gian, giá và setting `shipHours`

**Files:**
- Modify: `server/src/services/rental-time.ts`, `server/src/services/rental-pricing.ts`
- Modify: `server/src/types/rental-order.types.ts`, `server/src/constants/system-settings.ts`, `server/src/services/system-setting.service.ts`, `server/src/validations/system-setting.validation.ts`
- Test: `server/tests/unit/rental-time.unit.test.ts`, `server/tests/unit/rental-pricing.unit.test.ts`, `server/tests/rental-time.test.ts`, `server/tests/rental-pricing.test.ts`

**Interfaces:**
- Produces (trong `rental-time.ts`):
  - `assertRentalDays(days: number, settings: Pick<RentalSettings, 'maxDays'>): void` — ném `AppError(400,'VALIDATION_ERROR', 'Thời gian thuê từ 2 đến {maxDays} ngày')` khi không phải số nguyên hoặc ngoài khoảng.
  - `rentalPeriodFromReceipt(receivedAt: Date, days: number): RentalPeriod`
  - `resolveRentalPeriod(existing: RentalPeriod | undefined | null, receivedAt: Date, days: number): RentalPeriod` — trả `existing` nếu có `startDate` (đơn cũ), ngược lại `rentalPeriodFromReceipt`.
  - `requireRentalPeriod(order: { period?: RentalPeriod | null }): RentalPeriod` — ném `Error('Rental period missing')` nếu thiếu (dùng ở các bước sau khi nhận đồ).
  - `ownerResponseDue(createdAt: Date, s: RentalSettings): Date` (bỏ tham số `startDate`).
  - `paymentDue(acceptedAt: Date, s: RentalSettings, legacyStartDate?: Date): Date` — chỉ cắt ở `endOfStartDay` khi có `legacyStartDate`.
  - `shipDue(paidAt: Date, s: RentalSettings): Date` = `addHours(paidAt, s.shipHours)`.
  - Xoá `assertBookablePeriod` và `suggestFreeRange` (cùng test của chúng).
- Produces (trong `rental-pricing.ts`): `quotePricing(toy, days: number, settings): RentalPricing` (thay tham số `period`).
- Produces: `RentalSettings.shipHours: number`, `DEFAULT_RENTAL_SETTINGS.shipHours = 48`, `'shipHours'` trong `RENTAL_POLICY_FIELDS`.

- [ ] **Step 1: Viết test hỏng** trong `tests/unit/rental-time.unit.test.ts`:

```ts
it('UT-RT-20: ngày nhận là ngày 1, thuê 3 ngày thì kết thúc ngày thứ 3 (giờ VN)', () => {
  const p = rentalPeriodFromReceipt(new Date('2026-12-10T16:30:00Z'), 3); // 23:30 VN ngày 10
  expect(formatDateOnly(p.startDate)).toBe('2026-12-10');
  expect(formatDateOnly(p.endDate)).toBe('2026-12-12');
});
it('UT-RT-21: nhận lúc 00:30 VN tính ngày VN, không phải ngày UTC', () => {
  const p = rentalPeriodFromReceipt(new Date('2026-12-10T17:30:00Z'), 2);
  expect(formatDateOnly(p.startDate)).toBe('2026-12-11');
});
it('UT-RT-22: đơn cũ đã có period thì giữ nguyên', () => {
  const old = { startDate: new Date('2026-12-01T00:00:00Z'), endDate: new Date('2026-12-05T00:00:00Z') };
  expect(resolveRentalPeriod(old, new Date('2026-12-03T03:00:00Z'), 5)).toBe(old);
});
it.each([1, 31, 2.5, Number.NaN])('UT-RT-23: số ngày %s không hợp lệ', (d) => {
  expect(() => assertRentalDays(d, { maxDays: 30 })).toThrow(AppError);
});
it('UT-RT-24: hạn thanh toán đơn mới chỉ theo số giờ, đơn cũ vẫn cắt ở hết ngày bắt đầu', () => {
  const at = new Date('2026-12-10T10:00:00Z');
  expect(paymentDue(at, { ...DEFAULT_RENTAL_SETTINGS, paymentHours: 12 })).toEqual(new Date('2026-12-10T22:00:00Z'));
  expect(paymentDue(at, { ...DEFAULT_RENTAL_SETTINGS, paymentHours: 12 }, new Date('2026-12-10T00:00:00Z')))
    .toEqual(new Date('2026-12-10T17:00:00Z'));
});
it('UT-RT-25: hạn gửi hàng = lúc thanh toán + shipHours', () => {
  expect(shipDue(new Date('2026-12-10T00:00:00Z'), { ...DEFAULT_RENTAL_SETTINGS, shipHours: 48 }))
    .toEqual(new Date('2026-12-12T00:00:00Z'));
});
```

Và trong `tests/unit/rental-pricing.unit.test.ts`: `quotePricing({ priceOrRate: 45_000, depositPrice: 200_000 }, 3, settings)` cho `days: 3`, `rentalFee: 135_000`, `totalPayable: 335_000`.

- [ ] **Step 2: Chạy test, xác nhận hỏng**

Run (trong `server/`): `npx vitest run --config vitest.unit.config.ts tests/unit/rental-time.unit.test.ts tests/unit/rental-pricing.unit.test.ts`
Expected: FAIL (hàm chưa tồn tại / sai chữ ký).

- [ ] **Step 3: Cài đặt** các hàm trên; thêm `shipHours` vào `RentalSettings`, `DEFAULT_RENTAL_SETTINGS`, `RENTAL_POLICY_FIELDS`, danh sách key số trong `system-setting.service.ts` (cạnh `'receiptAutoConfirmHours'`), `SETTING_KEYS.rentalShipHours = 'rental.shipHours'` và một mục định nghĩa trong `system-settings.ts` (label `Hạn chủ đồ gửi hàng`, description `Tính từ lúc người thuê thanh toán. Quá hạn mà chủ đồ chưa gửi thì người thuê được huỷ không mất phí.`, `group: 'RENTAL'`, `appliesTo: NEW_RENTALS`, `...HOURS`), và zod `shipHours: z.number().describe('The Owner ships within these hours of payment')`. Thêm `'shipHours'` vào `PUBLIC_RENTAL_POLICY_KEYS`. Xoá test cũ của `assertBookablePeriod`/`suggestFreeRange` trong `tests/unit/rental-time.unit.test.ts` và `tests/rental-time.test.ts`.

- [ ] **Step 4: Chạy lại test unit + typecheck**

Run: `npx vitest run --config vitest.unit.config.ts` rồi `npm run typecheck`
Expected: test unit PASS. Typecheck sẽ báo lỗi ở `rental-order.service.ts`, `rental-system.service.ts` (chữ ký đổi) — các task sau sửa; chỉ cần không có lỗi trong file của task này.

- [ ] **Step 5: Commit** — đưa người dùng:

```bash
git add server/src/services/rental-time.ts server/src/services/rental-pricing.ts server/src/types/rental-order.types.ts server/src/constants/system-settings.ts server/src/services/system-setting.service.ts server/src/validations/system-setting.validation.ts server/tests
git commit -m "feat(rentals): tính kỳ thuê từ ngày nhận đồ và thêm hạn gửi hàng"
```

> Ghi chú: sau Task 1 typecheck toàn bộ server chưa xanh; Task 2–4 làm xanh lại. Nếu muốn mỗi commit đều build được, gộp lệnh commit của Task 1–4 thành một.

---

### Task 2: Quy tắc huỷ đơn đã thanh toán theo hạn gửi hàng

**Files:**
- Modify: `server/src/services/rental-cancel-policy.ts`
- Test: `server/tests/unit/rental-cancel-policy.unit.test.ts`

**Interfaces:**
- Consumes: `startOfRental` (đã có).
- Produces: `RentalCancelOrderInput` thành `{ status; pricing: { rentalFee; totalPayable }; period?: { startDate: Date } | null; shipDueAt?: Date | null }`. `decideRentalCancel` giữ chữ ký.

- [ ] **Step 1: Viết test hỏng**

```ts
it('UT-CP-20: người thuê huỷ đơn PAID trước hạn gửi hàng thì mất phí huỷ', () => {
  const d = decideRentalCancel(paidOrder({ shipDueAt: at('2026-12-12T00:00:00Z') }), 'RENTER', at('2026-12-11T00:00:00Z'), { cancelFeeRate: 0.2 });
  expect(d).toMatchObject({ allowed: true, fee: 20_000 });
});
it('UT-CP-21: quá hạn gửi hàng mà chủ đồ chưa gửi thì người thuê huỷ không mất phí', () => {
  const d = decideRentalCancel(paidOrder({ shipDueAt: at('2026-12-12T00:00:00Z') }), 'RENTER', at('2026-12-12T00:00:00Z'), { cancelFeeRate: 0.2 });
  expect(d).toMatchObject({ allowed: true, fee: 0, refund: 300_000 });
});
it('UT-CP-22: đơn cũ không có shipDueAt vẫn theo ngày bắt đầu', () => { /* period.startDate đã qua → fee 0 */ });
```

(`paidOrder` = `{ status: 'PAID', pricing: { rentalFee: 100_000, totalPayable: 300_000 }, ...overrides }`.)

- [ ] **Step 2: Chạy** `npx vitest run --config vitest.unit.config.ts tests/unit/rental-cancel-policy.unit.test.ts` — Expected: FAIL.
- [ ] **Step 3: Cài đặt** nhánh PAID/RENTER: miễn phí nếu `shipDueAt && now >= shipDueAt`, hoặc `period?.startDate && now >= startOfRental(period.startDate)`; còn lại tính phí như cũ.
- [ ] **Step 4: Chạy lại** — Expected: PASS.
- [ ] **Step 5: Commit** — `git add server/src/services/rental-cancel-policy.ts server/tests/unit/rental-cancel-policy.unit.test.ts` + `git commit -m "feat(rentals): huỷ miễn phí khi quá hạn gửi hàng"`.

---

### Task 3: Model, repository và API báo giá / tạo đơn theo số ngày

**Files:**
- Modify: `server/src/models/rental-order.model.ts`, `server/src/repositories/rental-order.repository.ts`, `server/src/validations/rental-order.validation.ts`, `server/src/services/rental-order.service.ts` (`assertCanRent`, `quote`, `create`), `server/src/services/rental-order.mapper.ts`, `server/src/types/rental-order.types.ts` (DTO), OpenAPI rental (`server/src/routes/*rental*.openapi.ts` hoặc nơi khai báo body `/rentals`, `/rentals/quote`)
- Test: `server/tests/rental-create.test.ts`, `server/tests/unit/rental-order.validation.test.ts`, `server/tests/unit/rental-order-mapper.test.ts`, `server/tests/rental-order-repository.test.ts`

**Interfaces:**
- Consumes: `assertRentalDays`, `quotePricing(toy, days, settings)`, `ownerResponseDue(createdAt, s)` từ Task 1.
- Produces:
  - Model: `period?: { startDate: Date; endDate: Date }` (bỏ `required`); thêm `shipDueAt?: Date`.
  - `RentalDaysInput { toyId: string; days: number }` và `validateRentalDaysInput(body: unknown): RentalDaysInput` (thay `RentalPeriodInput`/`validateRentalPeriodInput`). `days` phải là `number` nguyên; chuỗi `"3"` bị từ chối.
  - `RentalOrderRepository.hasActiveOrder(toyId: string, session?: ClientSession): Promise<boolean>` (thay `findOccupied`).
  - Quote DTO: `{ available: boolean; pricing: RentalPricing }` (bỏ `conflicts`).
  - DTO đơn (`toRentalOrderDto` và DTO danh sách/chi tiết): `period?: DateRange` (bỏ khi chưa có), thêm `shipDueAt?: Date`.

- [ ] **Step 1: Viết test hỏng** trong `tests/rental-create.test.ts` (thay các test dùng `startDate/endDate`, xoá test gợi ý khoảng trống):

```ts
it('tạo yêu cầu thuê 3 ngày: chưa có period, giá theo số ngày, hạn phản hồi theo giờ', async () => {
  const res = await create(renterAuth, { toyId, days: 3 });
  expect(res.status).toBe(201);
  const order = unwrap(res);
  expect(order.period).toBeUndefined();
  expect(order.pricing.days).toBe(3);
  expect(new Date(order.timer.dueAt).getTime()).toBe(clock.now().getTime() + 24 * 3_600_000);
});
it('món đang có đơn hoạt động thì yêu cầu mới bị từ chối 409', async () => {
  await create(renterAuth, { toyId, days: 3 });
  const res = await create(otherRenterAuth, { toyId, days: 2 });
  expect(res.status).toBe(409);
  expect(errorOf(res).code).toBe('TOY_CURRENTLY_RENTED');
});
it('hai yêu cầu cùng lúc chỉ một đơn được tạo', async () => {
  const [a, b] = await Promise.all([create(renterAuth, { toyId, days: 3 }), create(otherRenterAuth, { toyId, days: 3 })]);
  expect([a.status, b.status].sort()).toEqual([201, 409]);
  expect(await RentalOrder.countDocuments({ toyId })).toBe(1);
});
it('đơn trước đã kết thúc (huỷ/hoàn tất) thì món nhận yêu cầu mới', async () => { /* huỷ đơn 1 rồi tạo đơn 2 → 201 */ });
it('báo giá trả available=false khi món đang được thuê', async () => { /* POST /rentals/quote */ });
```

Trong `tests/unit/rental-order.validation.test.ts`: `it.each(['3', 2.5, undefined])('days %s không hợp lệ', …)` → `AppError` 400; `{ toyId, days: 3 }` hợp lệ. Trong mapper test: đơn không có `period` → DTO không có key `period`.

- [ ] **Step 2: Chạy** `npx vitest run tests/rental-create.test.ts` và `npx vitest run --config vitest.unit.config.ts tests/unit/rental-order.validation.test.ts tests/unit/rental-order-mapper.test.ts` — Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `create` vẫn `$inc bookingVersion` trên toy trong transaction (để tuần tự hoá yêu cầu cùng lúc), rồi `hasActiveOrder` → ném `AppError(409, 'TOY_CURRENTLY_RENTED', 'Đồ chơi đang được thuê, vui lòng quay lại sau.')`; tạo đơn không có `period`. `hasActiveOrder` = `exists({ toyId, status: { $nin: TERMINAL_RENTAL_STATUSES } })`. Cập nhật OpenAPI body thành `{ toyId, days }`.
- [ ] **Step 4: Chạy lại** các test ở Step 2 — Expected: PASS.
- [ ] **Step 5: Commit** — thêm các file trong **Files** + `git commit -m "feat(rentals): yêu cầu thuê theo số ngày, mỗi món một đơn hoạt động"`.

---

### Task 4: Chấp nhận, thanh toán, nhận đồ, tự xác nhận và các timer

**Files:**
- Modify: `server/src/services/rental-order.service.ts` (`accept`, `pay`, `receive`, `requestReturn`, `cancel` truyền `shipDueAt`, mọi chỗ đọc `period` sau khi nhận), `server/src/services/rental-system.service.ts` (`autoConfirmReceipt`, `expire`, `remindReturn`, overdue)
- Test: `server/tests/rental-handover.test.ts`, `server/tests/rental-pay.test.ts`, `server/tests/rental-timer.test.ts`, `server/tests/rental-cancel.test.ts`, `server/tests/rental-return.test.ts`

**Interfaces:**
- Consumes: `paymentDue(acceptedAt, s, legacyStartDate?)`, `shipDue`, `resolveRentalPeriod`, `requireRentalPeriod`, `returnReminderDue` (Task 1); `shipDueAt` trên model (Task 3).

- [ ] **Step 1: Viết test hỏng**

```ts
// rental-handover.test.ts
it('người thuê xác nhận nhận đồ lúc 23:30 giờ VN: kỳ thuê bắt đầu ngày đó, hạn trả hết ngày thứ N', async () => {
  // đơn mới days=3, đã ship; clock.set('2026-12-10T16:30:00Z'); POST /rentals/:id/receive
  expect(order.period).toEqual({ startDate: '2026-12-10', endDate: '2026-12-12' });
  expect(order.timer.kind).toBe('RETURN_REMINDER');
});
it('đơn cũ đã có period thì nhận đồ không đổi period', async () => { /* tạo đơn trực tiếp qua RentalOrder.create có period */ });
// rental-timer.test.ts
it('hết hạn xác nhận, hệ thống tự nhận đồ và ghi kỳ thuê từ ngày tự xác nhận', async () => { /* autoConfirmReceipt → period có startDate = vnToday(now) */ });
it('đơn mới hết hạn phản hồi không lỗi khi chưa có period', async () => { /* expire OWNER_RESPONSE */ });
// rental-pay.test.ts
it('thanh toán ghi shipDueAt = lúc thanh toán + 48 giờ', async () => {});
it('chấp nhận đơn mới: hạn thanh toán chỉ theo paymentHours', async () => {});
// rental-cancel.test.ts
it('người thuê huỷ đơn đã thanh toán khi quá hạn gửi hàng thì được hoàn đủ', async () => {});
// rental-return.test.ts
it('trả trễ 1 ngày so với hạn tính từ ngày nhận thì có phí trễ 1 ngày', async () => {});
```

- [ ] **Step 2: Chạy** `npx vitest run tests/rental-handover.test.ts tests/rental-pay.test.ts tests/rental-timer.test.ts tests/rental-cancel.test.ts tests/rental-return.test.ts` — Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `accept`: `paymentDue(now, settings, order.period?.startDate)`. `pay`: set `shipDueAt: shipDue(now, s)`. `receive` và `autoConfirmReceipt`: `const period = resolveRentalPeriod(existing.period, now, existing.pricing.days)`, set `period` cùng `rentalStartedAt`, timer `returnReminderDue(period.endDate, now, s)`. `expire`: `cutAtStartDay` chỉ khi `before.period?.startDate`. `requestReturn`, `remindReturn`, overdue: dùng `requireRentalPeriod(order).endDate`. Sửa thông báo cho chủ đồ khi nhận đồ: thêm `Hạn trả: hết ngày {dd/mm/yyyy}.`
- [ ] **Step 4: Chạy** toàn bộ `npm test` và `npm run typecheck` và `npm run lint` trong `server/` — Expected: tất cả PASS, typecheck xanh. Sửa các test khác còn gửi `startDate/endDate` lên `/rentals` hoặc gọi `quotePricing` cũ (tìm bằng `grep -rln "startDate" tests`); fixture tạo đơn trực tiếp có `period` vẫn hợp lệ như đơn cũ.
- [ ] **Step 5: Commit** — `git add server/src server/tests` + `git commit -m "feat(rentals): ghi kỳ thuê khi nhận đồ và hạn gửi hàng khi thanh toán"`.

---

### Task 5: Trạng thái "đang được thuê" ở trang đồ chơi và trợ lý AI

**Files:**
- Modify: `server/src/interfaces/toy-catalog.ports.ts`, `server/src/repositories/atlas-toy-catalog.repository.ts`, `server/src/services/toy-catalog.service.ts`, `server/src/controllers/toy-catalog.controller.ts` (nếu đọc `from`/`to`), `server/src/repositories/ai-advisor.repository.ts`
- Test: test hiện có của `/toys/:id/availability` (tìm bằng `grep -rln "availability" server/tests`), test ai-advisor repository

**Interfaces:**
- Produces: `ToyCatalogReadPort.hasActiveRental(toyId: string): Promise<boolean>` (thay `findAvailability`, xoá `OccupiedRentalPeriod`). `GET /toys/:toyId/availability` trả `{ available: boolean }`, không còn tham số `from`/`to`.

- [ ] **Step 1: Viết test hỏng:** món không có đơn → `{ available: true }`; có đơn `PENDING` → `{ available: false }`; đơn `COMPLETED` → `true`. Trợ lý AI: món có đơn `ACCEPTED` chưa có `period` không được gợi ý.
- [ ] **Step 2: Chạy** các file test đó — Expected: FAIL.
- [ ] **Step 3: Cài đặt.** AI advisor: `RentalOrder.distinct('toyId', { status: { $nin: TERMINAL_RENTAL_STATUSES } })` ở cả `findActive` và `hasUnavailableNamedToy` (bỏ điều kiện `period`); sửa comment BR-01 thành "chưa có đơn thuê đang hoạt động".
- [ ] **Step 4: Chạy** `npm test`, `npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(toys): hiển thị đồ chơi đang được thuê theo đơn hoạt động"` (kèm `git add` các file trên).

---

### Task 6: Frontend — thẻ đặt thuê chọn số ngày

**Files:**
- Modify: `frontend/src/features/toy-catalog/rental-request-api.ts`, `frontend/src/features/toy-catalog/toy-catalog-api.ts`, `frontend/src/features/toy-catalog/toy-catalog-queries.ts`, `frontend/src/features/toy-catalog/components/rental-booking-card.tsx` (viết lại phần chọn ngày), `frontend/src/features/toy-catalog/toy-detail.css`, `frontend/src/features/toy-catalog/components/rental-policy.tsx`, `frontend/src/features/system-settings/types.ts`
- Test: `frontend/src/features/toy-catalog/components/rental-booking-card.test.tsx`

**Interfaces:**
- Consumes: API Task 3 và Task 5.
- Produces: `RentalDaysInput { toyId: string; days: number }`; `rentalQuoteQuery(input)` với `queryKey: ['rental-quote', toyId, days]`; `RentalQuote { available; pricing }`; `CreatedRentalOrder.period?: DateRange`; `fetchToyAvailability(toyId): Promise<{ available: boolean }>`, `toyAvailabilityQuery(toyId)` với key `['toy-availability', toyId]`. Xoá `DatesUnavailableDetails`.

- [ ] **Step 1: Viết test hỏng** (mock `httpClient`, `userEvent`, truy vấn theo role/label):

```tsx
it('chọn 3 ngày thì hiện giá 3 ngày và gửi { toyId, days: 3 }', async () => {
  // label 'Số ngày thuê' (InputNumber hoặc nút +/-), mặc định 2
  // expect post nhận '/rentals', { toyId: toy.id, days: 3 }
  // expect screen.getByText(/Thời gian thuê tính từ ngày bạn nhận đồ/)
});
it('món đang được thuê thì khoá nút gửi và hiện "Đồ chơi đang được thuê"', async () => {});
it('không cho chọn quá maxDays', async () => {});
it('lỗi TOY_CURRENTLY_RENTED khi gửi thì hiện một thông báo lỗi', async () => {});
```

- [ ] **Step 2: Chạy** `npx vitest run src/features/toy-catalog/components/rental-booking-card.test.tsx` (trong `frontend/`) — Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Bỏ lịch tháng, khoảng ngày, gợi ý; giữ phần giá, voucher, đăng nhập, xác nhận và hạn phản hồi hiện có. Ô số ngày dùng antd `InputNumber` (min 2, max `policy.maxDays`, `precision={0}`). Dòng giải thích: `Thời gian thuê tính từ ngày bạn nhận đồ. Hạn trả là hết ngày thứ {days}.` `rental-policy.tsx`: đổi câu "Bạn chọn ngày nhận, ngày trả…" thành `Bạn chọn số ngày thuê (tối đa {maxDays} ngày) rồi gửi yêu cầu. Thời gian thuê bắt đầu từ ngày bạn nhận đồ.`; thêm dòng hạn gửi hàng `{formatHours(policy.shipHours)}`. Thêm `shipHours: number` vào `system-settings/types.ts`.
- [ ] **Step 4: Chạy** `npm test`, `npm run lint`, `npm run build` trong `frontend/` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(rentals): chọn số ngày thuê thay cho khoảng ngày"` (kèm `git add` các file trên).

---

### Task 7: Frontend — hiển thị đơn chưa có kỳ thuê

**Files:**
- Modify: `frontend/src/features/rentals/rental-orders-api.ts` (`period?:` ở `RentalOrder`, `RentalOrderDetail`; thêm `shipDueAt?: string`), `frontend/src/features/rentals/components/rental-parts.tsx`, `frontend/src/features/rentals/rental-display.ts`, `frontend/src/features/rentals/components/rental-handover-panel.tsx`, `frontend/src/features/rentals/components/rental-cancel-action.tsx`, `frontend/src/features/rentals/components/rental-return-panel.tsx`, `frontend/src/features/disputes/components/DisputeCasePanels.tsx`
- Test: `rental-handover-panel.test.tsx`, `rental-parts` test (tạo mới cạnh file nếu chưa có), `rental-cancel-action` test nếu có

**Interfaces:**
- Produces: `RentalPeriod` component nhận `{ period?: DateRange; days: number }`; khi thiếu `period` hiển thị `Bắt đầu khi nhận hàng · {days} ngày`.

- [ ] **Step 1: Viết test hỏng:** `RentalPeriod` không có `period` → thấy `Bắt đầu khi nhận hàng · 3 ngày`; có `period` → `Từ 2026-12-10 đến 2026-12-12, 3 ngày`. Bảng giao hàng của chủ đồ khi đơn PAID có `shipDueAt` → thấy `Gửi hàng trước` kèm giờ. Bảng nhận đồ của người thuê (đơn mới) → `Thời gian thuê bắt đầu tính từ hôm nay, hạn trả hết ngày {hôm nay + days − 1}`.
- [ ] **Step 2: Chạy** các test đó — Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `rentalDays` lấy `pricing.days` khi thiếu `period`. Panel giao hàng thay "Người thuê đặt nhận ngày…" bằng hạn gửi hàng (`shipDueAt`), giữ câu cũ cho đơn cũ. Panel huỷ: bỏ câu "Lịch từ … được mở lại" khi không có `period` (thay `Đồ chơi được mở lại cho người khác thuê.`). Panel trả đồ và tranh chấp chỉ hiển thị khi có `period` (sau khi nhận luôn có).
- [ ] **Step 4: Chạy** `npm test`, `npm run lint`, `npm run build` trong `frontend/` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(rentals): hiển thị đơn thuê chưa bắt đầu kỳ thuê"` (kèm `git add` các file trên).

---

### Task 8: Tài liệu và kiểm tra toàn bộ

**Files:**
- Modify: `server/docs/api/rentals.md` (body `/rentals`, `/rentals/quote`, lỗi `TOY_CURRENTLY_RENTED`, `period` tuỳ chọn, `shipDueAt`), `server/docs/api/` mục `/toys/:id/availability`, `server/docs/models.md` (`RentalOrder.period`, `shipDueAt`)

- [ ] **Step 1: Cập nhật tài liệu** theo các Interfaces ở Task 3 và Task 5.
- [ ] **Step 2: Chạy toàn bộ** trong `server/`: `npm run lint && npm test && npm run build`; trong `frontend/`: `npm run lint && npm test && npm run build` — Expected: tất cả PASS.
- [ ] **Step 3: Chạy thử luồng thật** bằng preview `backend` + `frontend`: đặt thuê 3 ngày → chủ đồ chấp nhận → thanh toán → gửi hàng → nhận hàng; trang đơn hiển thị kỳ thuê từ hôm nay tới hôm nay + 2; trang đồ chơi hiện "đang được thuê" trong suốt thời gian đó.
- [ ] **Step 4: Commit** — `git add server/docs` + `git commit -m "docs(rentals): cập nhật API thuê theo số ngày"`.
