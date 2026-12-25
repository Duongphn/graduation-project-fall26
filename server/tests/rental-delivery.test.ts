import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Address,
  OrderStatusHistory,
  RentalOrder,
  SystemSetting,
  Wallet,
  WalletTransaction,
} from '../src/models/index.js';
import { RentalTimerService } from '../src/services/rental-timer.service.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
  fund,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const HOME = {
  recipientName: 'Nguyễn Thị Thuê',
  phone: '0912345678',
  province: 'Hà Nội',
  ward: 'Phường Cầu Giấy',
  street: '12 Trần Thái Tông',
};

describe('Đơn thuê: địa chỉ nhận đồ, cách giao, phí huỷ và timer (DEF-ST-15, DEF-UT-13, DEF-ST-114, DEF-UT-14)', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let ledger: any;
  let toyId: string;
  let renterId: string;
  let ownerId: string;
  let renter: any;
  let owner: any;
  let admin: any;

  beforeAll(async () => {
    await startReplSet();
  });
  afterAll(async () => {
    await stopReplSet();
  });
  beforeEach(async () => {
    await resetDatabase();
    clock = new FakeClock('2026-11-01T03:00:00Z');
    const built = buildRentalApp(clock);
    ({ app, notifier, ledger } = built as any);
    ownerId = (await createUser())._id.toString();
    renterId = (await createUser())._id.toString();
    owner = authHeader(ownerId);
    renter = authHeader(renterId);
    admin = authHeader((await createUser({ role: 'ADMIN' }))._id.toString(), 'ADMIN');
    toyId = (await createRentToy(ownerId))._id.toString();
  });

  const book = async (): Promise<string> => {
    const res = await request(app).post('/api/v1/rentals').set(renter).send({ toyId, days: 3 });
    expect(res.status).toBe(201);
    return res.body.data.id;
  };
  const act = (id: string, action: string, auth: any) =>
    request(app).post(`/api/v1/rentals/${id}/${action}`).set(auth);
  const detail = async (id: string, auth: any) =>
    (await request(app).get(`/api/v1/rentals/${id}`).set(auth)).body.data;
  const pay = async (id: string) => {
    await act(id, 'accept', owner);
    await fund(renterId, 500_000);
    expect((await act(id, 'pay', renter)).status).toBe(200);
  };

  it('chụp địa chỉ mặc định khi gửi yêu cầu; sửa sổ địa chỉ sau đó không đổi đơn', async () => {
    await Address.create({ userId: renterId, ...HOME, street: '1 Phố Cũ' });
    const main = await Address.create({ userId: renterId, ...HOME, isDefault: true });
    const id = await book();
    await Address.updateOne({ _id: main._id }, { $set: { street: '99 Phố Mới' } });
    expect((await detail(id, renter)).delivery).toEqual(HOME);
  });

  it('không dùng địa chỉ đã xoá; người thuê chưa có địa chỉ vẫn gửi được yêu cầu', async () => {
    await Address.create({ userId: renterId, ...HOME, status: 'hidden' });
    const id = await book();
    expect(await detail(id, renter)).not.toHaveProperty('delivery');
  });

  it('chỉ hiện cho hai bên khi đơn đang diễn ra, cho Admin khi có khiếu nại', async () => {
    await Address.create({ userId: renterId, ...HOME, isDefault: true });
    const id = await book();
    const seen = async (status: string) => {
      await RentalOrder.updateOne({ _id: id }, { $set: { status } });
      return Promise.all(
        [renter, owner, admin].map(async (auth) => 'delivery' in (await detail(id, auth))),
      );
    };
    expect(await seen('PENDING')).toEqual([true, false, false]);
    for (const status of ['ACCEPTED', 'PAID', 'SHIPPING', 'IN_USE', 'RETURNING']) {
      expect(await seen(status)).toEqual([true, true, false]);
    }
    expect(await seen('DISPUTING')).toEqual([true, true, true]);
    for (const status of ['COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED']) {
      expect(await seen(status)).toEqual([false, false, false]);
    }
  });

  it('không lộ địa chỉ qua danh sách đơn hay kết quả thao tác', async () => {
    await Address.create({ userId: renterId, ...HOME, isDefault: true });
    const id = await book();
    const accepted = await act(id, 'accept', owner);
    const list = await request(app).get('/api/v1/rentals?role=owner').set(owner);
    expect(JSON.stringify([accepted.body, list.body])).not.toContain(HOME.phone);
  });

  it('người thuê đổi sang địa chỉ khác trong sổ của mình trước khi giao, chủ đồ được báo', async () => {
    const other = await Address.create({ userId: renterId, ...HOME, street: '5 Láng Hạ' });
    const strangers = await Address.create({ userId: ownerId, ...HOME });
    const id = await book();
    await act(id, 'accept', owner);
    notifier.sent.length = 0;
    const change = (addressId: unknown, auth = renter) =>
      request(app).patch(`/api/v1/rentals/${id}/delivery`).set(auth).send({ addressId });

    expect((await change(other._id.toString())).status).toBe(200);
    expect((await detail(id, owner)).delivery.street).toBe('5 Láng Hạ');
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0].userId).toBe(ownerId);
    // Địa chỉ và số điện thoại không nằm trong thông báo
    expect(notifier.sent[0].body).not.toMatch(/Láng Hạ|0912345678/);

    expect((await change(strangers._id.toString())).status).toBe(404);
    expect((await change('abc')).status).toBe(400);
    expect((await change({ $ne: null })).status).toBe(400);
    expect((await change(other._id.toString(), owner)).status).toBe(403);

    await RentalOrder.updateOne({ _id: id }, { $set: { status: 'SHIPPING' } });
    expect((await change(other._id.toString())).status).toBe(409);
  });

  it('ghi cách giao, đơn vị vận chuyển và mã vận đơn khi chủ đồ xác nhận đã giao', async () => {
    const id = await book();
    await pay(id);
    const wrong = await act(id, 'ship', owner).field('method', 'DRONE').attach('photos', JPEG, 'a.jpg');
    expect(wrong.status).toBe(400);
    const ok = await act(id, 'ship', owner)
      .field('method', 'DELIVERY')
      .field('carrierName', '  GHN ')
      .field('trackingCode', ' GHN123 ')
      .attach('photos', JPEG, 'a.jpg');
    expect(ok.status).toBe(200);
    expect(ok.body.data.handover).toMatchObject({
      method: 'DELIVERY',
      carrierName: 'GHN',
      trackingCode: 'GHN123',
    });
  });

  it('client cũ không gửi cách giao vẫn giao được', async () => {
    const id = await book();
    await pay(id);
    const ok = await act(id, 'ship', owner).attach('photos', JPEG, 'a.jpg');
    expect(ok.status).toBe(200);
    expect(ok.body.data.handover).not.toHaveProperty('method');
  });

  it('trả hạn khiếu nại theo số giờ của đơn sau khi nhận đồ, cả khi đã hết hạn', async () => {
    await SystemSetting.create({ key: 'rental.renterComplaintHours', value: '12' });
    const id = await book();
    await pay(id);
    await act(id, 'ship', owner).attach('photos', JPEG, 'a.jpg');
    expect(await detail(id, renter)).not.toHaveProperty('complaintDueAt');
    await act(id, 'receive', renter).attach('photos', JPEG, 'b.jpg');
    clock.advanceHours(30);
    expect((await detail(id, renter)).complaintDueAt).toBe('2026-11-01T15:00:00.000Z');
  });

  it('phí huỷ của chủ đồ có mô tả riêng trong lịch sử ví, số tiền không đổi', async () => {
    const id = await book();
    await pay(id);
    expect((await act(id, 'cancel', renter).send({ reason: 'Đổi kế hoạch' })).status).toBe(200);
    const row = async (userId: string) => {
      const wallet = await Wallet.findOne({ userId });
      return WalletTransaction.findOne({ walletId: wallet!._id, postingKey: `rental:${id}:cancel` }).lean();
    };
    expect(await row(ownerId)).toMatchObject({ amount: 30_000, type: 'credit', description: 'Phí hủy đơn thuê nhận được' });
    expect(await row(renterId)).toMatchObject({ amount: 320_000, type: 'credit', description: 'Hoàn tiền hủy đơn thuê' });
  });

  // R03 Bảng 20: phần đang làm dở được hoàn lại hết, lượt chạy sau thử lại
  it('timer lỗi giữa chừng: đơn, ví và lịch sử giữ nguyên, lượt sau quyết toán được', async () => {
    const id = await book();
    await pay(id);
    await act(id, 'ship', owner).attach('photos', JPEG, 'a.jpg');
    await act(id, 'receive', renter).attach('photos', JPEG, 'b.jpg');
    await act(id, 'return', renter).attach('photos', JPEG, 'c.jpg');
    clock.advanceHours(48);

    const { rentalSystemService, rentalOrderRepository } = app.locals.container;
    const timer = new RentalTimerService(rentalSystemService, rentalOrderRepository, clock, { error: () => {} });
    const history = await OrderStatusHistory.countDocuments({ orderId: id });
    // Bút toán đã ghi xong thì bước ghi lịch sử lỗi
    const failing = vi.spyOn(OrderStatusHistory, 'create').mockRejectedValueOnce(new Error('mất kết nối'));
    expect(await timer.runDue()).toEqual({ processed: 0, failed: 1 });
    failing.mockRestore();
    expect((await RentalOrder.findById(id))?.status).toBe('RETURNING');
    expect((await ledger.getOrCreateSystemWallet('escrow')).balance).toBe(350_000);
    expect(await OrderStatusHistory.countDocuments({ orderId: id })).toBe(history);

    expect(await timer.runDue()).toEqual({ processed: 1, failed: 0 });
    expect((await RentalOrder.findById(id))?.status).toBe('COMPLETED');
    expect((await ledger.getOrCreateSystemWallet('escrow')).balance).toBe(0);
  });

  it('thông báo hết hạn ghi số giờ lẻ bằng dấu phẩy (DEF-ST-112)', async () => {
    await SystemSetting.create({ key: 'rental.ownerResponseHours', value: '0.5' });
    const id = await book();
    clock.advanceHours(1);
    await app.locals.container.rentalSystemService.expire(id, 'OWNER_RESPONSE');
    const bodies = notifier.sent.map((n: any) => n.body).join(' | ');
    expect(bodies).toContain('trong vòng 0,5 giờ');
    expect(bodies).not.toContain('0.5');
  });
});
