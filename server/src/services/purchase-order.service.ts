import { type ClientSession, type HydratedDocument, type Model, Types } from 'mongoose';
import { env } from '../config/env.js';
import { type ResaleOrderStatus } from '../constants/resale-order-status.js';
import { type RequestActor } from '../types/request-actor.js';
import { type WalletLedgerPort } from '../interfaces/wallet.ports.js';
import {
  type IPurchaseOrder,
  PurchaseOrder,
  type PurchaseCancelSource,
} from '../models/purchase-order.model.js';
import { Toy, type ToyDocument } from '../models/toy.model.js';
import { User } from '../models/user.model.js';
import { withTransaction } from '../repositories/transaction.js';
import { AppError } from '../utils/app-error.js';
import { notify } from '../utils/notify.js';
import {
  DEFAULT_PURCHASE_SETTINGS,
  type PurchaseSettings,
} from '../constants/system-settings.js';
import { formatHours } from './rental-time.js';
import { SystemSettingService } from './system-setting.service.js';
import { type PurchaseCancelActor } from '../types/order-cancel.types.js';
import { decidePurchaseCancel } from './purchase-cancel-policy.js';
import {
  type CancelPurchaseInput,
  type ConfirmDeliveredInput,
  type ConfirmShippingInput,
  type CreateBuyNowInput,
  PURCHASE_PHOTO_PATTERN,
  PURCHASE_PHOTO_URL_PATTERN,
  type QuotePurchasePricingInput,
} from '../validations/purchase-order.validation.js';

export interface PurchasePricingQuote {
  toyId: string;
  title: string;
  toyImage?: string | undefined;
  sellerId: string;
  sellerName?: string | undefined;
  deliveryMethod: string;
  itemPrice: number;
  shippingFee: number;
  platformFee: number;
  platformFeeRate: number;
  totalPayable: number;
  sellerNet: number;
}

/** Một lần đổi trạng thái: lúc nào và ai làm (GB-19). SYSTEM là job hẹn giờ, không có userId. */
export interface PurchaseHistoryEntryDto {
  status: ResaleOrderStatus;
  at: string;
  by: PurchaseCancelSource;
  userId?: string | undefined;
}

export interface PurchaseOrderDto {
  id: string;
  code: string;
  buyerId: string;
  sellerId: string;
  /** Tên hai bên: chỉ có ở chi tiết đơn (GET /:orderId) */
  buyerName?: string | undefined;
  sellerName?: string | undefined;
  toyId: string;
  itemDetails: {
    title: string;
    condition?: string | undefined;
    image?: string | undefined;
  };
  deliveryMethod: string;
  deliveryInfo?: {
    recipientName: string;
    recipientPhone: string;
    province?: string | undefined;
    district?: string | undefined;
    ward?: string | undefined;
    street?: string | undefined;
    notes?: string | undefined;
  } | undefined;
  shippingInfo?: {
    carrierName: string;
    trackingCode?: string | undefined;
    photos?: Array<{ url: string; publicId?: string | undefined }> | undefined;
    shippedAt?: string | undefined;
    note?: string | undefined;
  } | undefined;
  pricing: {
    itemPrice: number;
    shippingFee: number;
    platformFee: number;
    /** Commission rate kept on the order (GB-38); missing on orders created before UC30 */
    platformFeeRate?: number | undefined;
    totalPayable: number;
    sellerNet: number;
  };
  /** Time limits kept on the order (GB-38); missing on orders created before UC30 */
  policy?: { shipDeadlineHours: number; autoCompleteDays: number } | undefined;
  status: string;
  paidAt?: string | undefined;
  shippedAt?: string | undefined;
  deliveredAt?: string | undefined;
  receiptPhotos?: Array<{ url: string; publicId?: string | undefined }> | undefined;
  receiptNote?: string | undefined;
  completedAt?: string | undefined;
  cancelledAt?: string | undefined;
  /** Ai hủy và lý do; không có trên đơn hủy trước khi có chức năng tự hủy */
  cancellation?: { by: PurchaseCancelSource; reason: string } | undefined;
  settlement?: {
    settledAt: string;
    sellerReceived: number;
    platformFee: number;
    autoSettled?: boolean | undefined;
  } | undefined;
  /** Admin đang giữ tiền vì người mua đã báo cáo người bán (UC28, UC29) */
  payoutHold?: { heldAt: string; note: string } | undefined;
  timer?: {
    dueAt?: string | undefined;
  } | undefined;
  /** Các lần đổi trạng thái, cũ nhất trước */
  history: PurchaseHistoryEntryDto[];
  createdAt: string;
}

const HOUR_MS = 60 * 60 * 1000;

// Mặc định khi chưa có Cấu hình hệ thống (UC30); Admin đổi được, đơn mới lấy giá trị lúc tạo (GB-38).
/** Phí giao tận nơi người mua trả; người bán tự gửi qua đơn vị vận chuyển nên nhận lại khoản này */
export const PURCHASE_SHIPPING_FEE = DEFAULT_PURCHASE_SETTINGS.shippingFee;
/** Hoa hồng ToyFlow, tính trên giá món, trừ vào tiền người bán nhận */
export const PURCHASE_PLATFORM_FEE_RATE = DEFAULT_PURCHASE_SETTINGS.commissionRate;
/** Người bán phải gửi hàng trong 48 giờ kể từ lúc người mua thanh toán, quá hạn đơn tự huỷ + hoàn tiền */
export const PURCHASE_SHIP_DEADLINE_MS = DEFAULT_PURCHASE_SETTINGS.shipDeadlineHours * HOUR_MS;
/** Sau 7 ngày kể từ lúc gửi, nếu người mua không xác nhận hay khiếu nại thì đơn tự hoàn tất */
export const PURCHASE_AUTO_COMPLETE_MS = DEFAULT_PURCHASE_SETTINGS.autoCompleteDays * 24 * HOUR_MS;

/** Hạn của đơn (bản sao lúc tạo); đơn tạo trước UC30 không có bản sao thì dùng mặc định cũ */
const policyOf = (order: Pick<IPurchaseOrder, 'policy'>) => ({
  shipDeadlineHours: order.policy?.shipDeadlineHours ?? DEFAULT_PURCHASE_SETTINGS.shipDeadlineHours,
  autoCompleteDays: order.policy?.autoCompleteDays ?? DEFAULT_PURCHASE_SETTINGS.autoCompleteDays,
});

/** Lý do người dùng nhập thành một câu: thêm dấu chấm nếu chưa có dấu kết câu */
const asSentence = (text: string) => {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/** 0.05 → "5%", 0.075 → "7,5%" */
const ratePercent = (rate: number) =>
  `${(Math.round(rate * 10_000) / 100).toLocaleString('vi-VN')}%`;

/** Đọc cấu hình mua bán (UC30); test truyền bản giả */
export interface PurchaseSettingsProvider {
  getPurchaseSettings(): Promise<PurchaseSettings>;
}
/** Người bán tự giao tận tay: không có mã vận đơn (cùng giá trị với ô chọn ở frontend) */
export const HAND_DELIVERY_CARRIER = 'Giao trực tiếp';

/**
 * Tiền một đơn mua: người mua trả giá món + phí giao; người bán nhận giá món + phí giao − hoa hồng.
 * Hoa hồng và phí giao lấy từ Cấu hình hệ thống lúc tạo đơn và lưu lại trên đơn (GB-38).
 */
export function computePurchasePricing(
  itemPrice: number,
  deliveryMethod: string,
  settings: Pick<PurchaseSettings, 'commissionRate' | 'shippingFee'> = DEFAULT_PURCHASE_SETTINGS,
) {
  const shippingFee = deliveryMethod === 'LOCAL_PICKUP' ? 0 : settings.shippingFee;
  const platformFee = Math.round(itemPrice * settings.commissionRate);
  return {
    itemPrice,
    shippingFee,
    platformFee,
    platformFeeRate: settings.commissionRate,
    totalPayable: itemPrice + shippingFee,
    sellerNet: itemPrice + shippingFee - platformFee,
  };
}

/** Ảnh phải do chính người gọi tải lên kho ảnh của ToyFlow (mẫu public_id đã kiểm tra ở validation) */
function assertOwnPhotos(photos: ConfirmShippingInput['photos'], userId: string): void {
  const owned = photos.every((photo) => {
    const cloudName = PURCHASE_PHOTO_URL_PATTERN.exec(photo.url)?.[1];
    return (
      PURCHASE_PHOTO_PATTERN.exec(photo.publicId)?.[1] === userId &&
      (!env.cloudinaryCloudName || cloudName === env.cloudinaryCloudName)
    );
  });
  if (!owned) {
    throw new AppError(422, 'PURCHASE_PHOTO_NOT_OWNED', 'Ảnh phải do chính bạn tải lên qua ToyFlow.');
  }
}

/**
 * Lịch sử trạng thái dựng từ mốc thời gian lưu trên đơn, nên đơn cũ cũng có. Mỗi bước chỉ một bên làm
 * được: người mua trả tiền, báo đã giao và xác nhận nhận hàng; người bán gửi hàng; job tự hoàn tất hoặc tự huỷ.
 */
function historyOf(doc: IPurchaseOrder): PurchaseHistoryEntryDto[] {
  const entry = (
    status: ResaleOrderStatus,
    at: Date | undefined | null,
    by: PurchaseCancelSource,
  ): PurchaseHistoryEntryDto[] => {
    if (!at) return [];
    const userId = by === 'BUYER' ? doc.buyerId : by === 'SELLER' ? doc.sellerId : undefined;
    return [{ status, at: at.toISOString(), by, ...(userId ? { userId: userId.toString() } : {}) }];
  };
  return [
    ...entry('PAID', doc.paidAt, 'BUYER'),
    ...entry('SHIPPING', doc.shippedAt, 'SELLER'),
    ...entry('DELIVERED', doc.deliveredAt, 'BUYER'),
    ...entry('COMPLETED', doc.completedAt, doc.settlement?.autoSettled ? 'SYSTEM' : 'BUYER'),
    // Đơn huỷ không có `cancellation` là đơn job tự huỷ trước khi có chức năng huỷ
    ...entry('CANCELLED', doc.cancelledAt, doc.cancellation?.by ?? 'SYSTEM'),
  ];
}

const CODE_CHARS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generatePurchaseCode(now: Date): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  let rand = '';
  for (let i = 0; i < 5; i++) {
    rand += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return `PO${yy}${mm}${dd}-${rand}`;
}

export class PurchaseOrderService {
  private readonly ledger: WalletLedgerPort;
  private readonly toyModel: Model<ToyDocument>;
  private readonly purchaseOrderModel: Model<IPurchaseOrder>;
  private readonly settings: PurchaseSettingsProvider;

  public constructor(
    ledger: WalletLedgerPort,
    toyModel: Model<ToyDocument> = Toy as unknown as Model<ToyDocument>,
    purchaseOrderModel: Model<IPurchaseOrder> = PurchaseOrder,
    settings: PurchaseSettingsProvider = new SystemSettingService(),
  ) {
    this.ledger = ledger;
    this.toyModel = toyModel;
    this.purchaseOrderModel = purchaseOrderModel;
    this.settings = settings;
  }

  /**
   * Báo giá tính tiền mua ngay và phí giao hàng trước khi thanh toán
   */
  public async quotePricing(input: QuotePurchasePricingInput): Promise<PurchasePricingQuote> {
    const toy = await this.toyModel.findById(input.toyId).lean();
    if (!toy || toy.status !== 'active') {
      throw new AppError(404, 'TOY_NOT_FOUND', 'Món đồ chơi không tồn tại hoặc đã bị ẩn.');
    }

    if (toy.listingType !== 'sell') {
      throw new AppError(400, 'INVALID_LISTING_TYPE', 'Món đồ chơi này không phải là bài đăng bán lại.');
    }

    if (toy.quantity < 1) {
      throw new AppError(409, 'TOY_OUT_OF_STOCK', 'Món đồ chơi đã được bán hoặc không còn sẵn.');
    }

    const [seller, settings] = await Promise.all([
      User.findById(toy.ownerId).select('fullName phone').lean(),
      this.settings.getPurchaseSettings(),
    ]);

    return {
      toyId: toy._id.toString(),
      title: toy.title,
      toyImage: toy.images?.[0]?.url,
      sellerId: toy.ownerId.toString(),
      sellerName: seller?.fullName,
      deliveryMethod: input.deliveryMethod,
      ...computePurchasePricing(toy.priceOrRate, input.deliveryMethod, settings),
    };
  }

  /**
   * Mua ngay: Khóa tin chống bán trùng + Thanh toán ví vào Escrow + Chuyển đơn sang PAID
   */
  public async buyNow(actor: RequestActor, input: CreateBuyNowInput): Promise<PurchaseOrderDto> {
    // GB-06: only identity-verified accounts may pay (same check as renting)
    const buyer = await User.findById(actor.userId).select('verificationStatus').lean();
    if (!buyer || buyer.verificationStatus !== 'verified') {
      throw new AppError(403, 'USER_NOT_VERIFIED', 'Tài khoản chưa được xác thực danh tính.');
    }

    const now = new Date();
    // GB-38: hoa hồng, phí giao và các hạn của đơn lấy theo cấu hình lúc tạo đơn và lưu trên đơn
    const settings = await this.settings.getPurchaseSettings();
    const policy = {
      shipDeadlineHours: settings.shipDeadlineHours,
      autoCompleteDays: settings.autoCompleteDays,
    };

    const result = await withTransaction(async (session: ClientSession) => {
      // 1. Atomic Lock món đồ chơi: chuyển status sang hidden và giảm quantity
      const lockedToy = await this.toyModel.findOneAndUpdate(
        {
          _id: new Types.ObjectId(input.toyId),
          listingType: 'sell',
          status: 'active',
          quantity: { $gte: 1 },
        },
        {
          $set: { status: 'hidden' },
          $inc: { quantity: -1, bookingVersion: 1 },
        },
        { session, new: true },
      );

      if (!lockedToy) {
        throw await this.notBuyableError(input.toyId, session);
      }

      if (lockedToy.ownerId.toString() === actor.userId) {
        throw new AppError(
          400,
          'CANNOT_BUY_OWN_TOY',
          'Bạn không thể tự mua món đồ chơi do chính mình đăng bán.',
        );
      }

      // 2. Tính toán giá & phí giao
      const pricing = computePurchasePricing(lockedToy.priceOrRate, input.deliveryMethod, settings);
      const { totalPayable } = pricing;

      // 3. Kiểm tra số dư ví người mua & Lấy ví Escrow
      const [buyerWallet, escrowWallet] = await Promise.all([
        this.ledger.getOrCreateUserWallet(actor.userId, session),
        this.ledger.getOrCreateSystemWallet('escrow', session),
      ]);

      if (buyerWallet.balance < totalPayable) {
        throw new AppError(
          400,
          'INSUFFICIENT_WALLET_BALANCE',
          `Số dư ví không đủ. Cần thanh toán ${totalPayable.toLocaleString('vi-VN')} đ (số dư ví hiện tại: ${buyerWallet.balance.toLocaleString('vi-VN')} đ).`,
          {
            required: totalPayable,
            currentBalance: buyerWallet.balance,
            missing: totalPayable - buyerWallet.balance,
          },
        );
      }

      // 4. Tạo mã đơn hàng độc nhất
      const code = generatePurchaseCode(now);

      const parsedDetails = {
        title: lockedToy.title,
        condition: lockedToy.condition,
        image: lockedToy.images?.[0]?.url,
      };

      // 5. Tạo đơn PurchaseOrder với trạng thái PAID
      const dueAt = new Date(now.getTime() + policy.shipDeadlineHours * HOUR_MS);
      const createdOrders = await this.purchaseOrderModel.create(
        [
          {
            code,
            buyerId: new Types.ObjectId(actor.userId),
            sellerId: lockedToy.ownerId,
            toyId: lockedToy._id,
            itemDetails: JSON.stringify(parsedDetails),
            price: totalPayable,
            deliveryMethod: input.deliveryMethod,
            deliveryInfo: {
              recipientName: input.recipientName || '',
              recipientPhone: input.recipientPhone || '',
              province: input.province,
              district: input.district,
              ward: input.ward,
              street: input.street,
              notes: input.notes,
            },
            pricing,
            policy,
            status: 'PAID',
            paidAt: now,
            timer: { dueAt },
          },
        ],
        { session },
      );

      const orderDoc = createdOrders[0];
      if (!orderDoc) {
        throw new AppError(500, 'CREATE_ORDER_FAILED', 'Không thể khởi tạo đơn mua hàng.');
      }

      // 6. Thực hiện bút toán kép Ledger: Trừ ví người mua -> Chuyển vào Ví Escrow
      await this.ledger.post(
        `purchase_order_pay_${orderDoc._id.toString()}`,
        { kind: 'purchase_order', id: orderDoc._id.toString() },
        [
          { walletId: buyerWallet.id, amount: -totalPayable },
          { walletId: escrowWallet.id, amount: totalPayable },
        ],
        session,
        `Thanh toán mua đồ chơi đơn #${orderDoc.code} vào Escrow`,
      );

      return {
        order: orderDoc,
        toy: lockedToy,
      };
    });

    const { order, toy } = result;

    // 7. Gửi thông báo Domain Event sau khi transaction đã commit thành công. Chỉ báo người bán (UC13):
    // người mua là người vừa thao tác, thấy kết quả ngay trên màn hình (UC26 bước 2.1)
    notify({
      type: 'PURCHASE_ORDER',
      to: [toy.ownerId.toString()],
      title: 'Đơn mua mới đã thanh toán',
      body: `Người mua đã thanh toán đơn hàng ${order.code} vào Escrow sàn. Vui lòng chuẩn bị và giao hàng sớm.`,
      link: `/purchases/${order._id.toString()}`,
      actorId: actor.userId,
    });

    return this.toDto(order);
  }

  /**
   * Why the lock in buyNow failed: the same errors as the quote for a missing toy or a toy that is
   * not for sale; a sell toy that is hidden or out of stock was bought first.
   */
  private async notBuyableError(toyId: string, session: ClientSession): Promise<AppError> {
    const toy = await this.toyModel
      .findById(toyId)
      .select('listingType status')
      .session(session)
      .lean();
    if (!toy || toy.status === 'pending') {
      return new AppError(404, 'TOY_NOT_FOUND', 'Món đồ chơi không tồn tại hoặc đã bị ẩn.');
    }
    if (toy.listingType !== 'sell') {
      return new AppError(400, 'INVALID_LISTING_TYPE', 'Món đồ chơi này không phải là bài đăng bán lại.');
    }
    return new AppError(
      409,
      'TOY_ALREADY_SOLD',
      'Món đồ chơi này đã có người đặt mua trước hoặc không còn khả dụng.',
    );
  }

  /**
   * Lấy chi tiết đơn mua
   */
  public async getOrderDetail(actor: RequestActor, orderId: string): Promise<PurchaseOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }

    const order = await this.purchaseOrderModel.findById(orderId).lean();
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    const isBuyer = order.buyerId.toString() === actor.userId;
    const isSeller = order.sellerId.toString() === actor.userId;
    const isAdmin = actor.actorType === 'ADMIN';

    if (!isBuyer && !isSeller && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng này.');
    }

    const parties = await User.find({ _id: { $in: [order.buyerId, order.sellerId] } })
      .select('fullName')
      .lean();
    const nameOf = (id: Types.ObjectId) =>
      parties.find((user) => user._id.toString() === id.toString())?.fullName;

    return {
      ...this.toDto(order as unknown as IPurchaseOrder),
      buyerName: nameOf(order.buyerId),
      sellerName: nameOf(order.sellerId),
    };
  }

  /**
   * Danh sách đơn mua của tôi (Tôi là người mua)
   */
  public async listMyPurchases(
    actor: RequestActor,
    page = 1,
    limit = 10,
    status?: ResaleOrderStatus,
  ): Promise<{ items: PurchaseOrderDto[]; total: number; page: number; limit: number }> {
    const filter = {
      buyerId: new Types.ObjectId(actor.userId),
      ...(status ? { status } : {}),
    };
    const skip = (Math.max(1, page) - 1) * limit;

    const [items, total] = await Promise.all([
      this.purchaseOrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      this.purchaseOrderModel.countDocuments(filter),
    ]);

    return {
      items: (items as unknown as IPurchaseOrder[]).map((doc) => this.toDto(doc)),
      total,
      page,
      limit,
    };
  }

  /**
   * Danh sách đơn bán của tôi (Tôi là người bán)
   */
  public async listMySales(
    actor: RequestActor,
    page = 1,
    limit = 10,
    status?: ResaleOrderStatus,
  ): Promise<{ items: PurchaseOrderDto[]; total: number; page: number; limit: number }> {
    const filter = {
      sellerId: new Types.ObjectId(actor.userId),
      ...(status ? { status } : {}),
    };
    const skip = (Math.max(1, page) - 1) * limit;

    const [items, total] = await Promise.all([
      this.purchaseOrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      this.purchaseOrderModel.countDocuments(filter),
    ]);

    return {
      items: (items as unknown as IPurchaseOrder[]).map((doc) => this.toDto(doc)),
      total,
      page,
      limit,
    };
  }

  /**
   * Seller xác nhận gửi hàng (PAID -> SHIPPING)
   * Lưu ảnh đóng gói + mã vận đơn + đặt timer tự động nhận hàng
   */
  public async confirmShipping(
    actor: RequestActor,
    orderId: string,
    input: ConfirmShippingInput,
  ): Promise<PurchaseOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }

    const order = await this.purchaseOrderModel.findById(orderId);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    if (order.sellerId.toString() !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ người bán mới có quyền xác nhận gửi hàng.');
    }

    if (order.status !== 'PAID') {
      throw new AppError(
        400,
        'INVALID_ORDER_STATUS',
        `Không thể gửi hàng cho đơn đang ở trạng thái ${order.status}. Đơn phải ở trạng thái PAID.`,
      );
    }

    const now = new Date();
    if (order.timer?.dueAt && order.timer.dueAt <= now) {
      throw new AppError(
        409,
        'SHIP_DEADLINE_PASSED',
        `Đã quá hạn ${formatHours(policyOf(order).shipDeadlineHours)} gửi hàng. Đơn sẽ tự huỷ và hoàn tiền cho người mua.`,
      );
    }

    // Bằng chứng gửi hàng để đối chiếu khi có khiếu nại
    if (input.photos.length === 0) {
      throw new AppError(
        400,
        'SHIPPING_PHOTO_REQUIRED',
        'Vui lòng tải lên ít nhất 1 ảnh đóng gói hoặc bàn giao.',
      );
    }
    assertOwnPhotos(input.photos, actor.userId);
    const handedOver =
      order.deliveryMethod === 'LOCAL_PICKUP' || input.carrierName === HAND_DELIVERY_CARRIER;
    if (!handedOver && !input.trackingCode) {
      throw new AppError(
        400,
        'TRACKING_CODE_REQUIRED',
        'Vui lòng nhập mã vận đơn của đơn vị vận chuyển.',
      );
    }

    // Hết hạn của đơn (mặc định 7 ngày) mà người mua không xác nhận, không khiếu nại thì tự hoàn tất
    const autoConfirmDueAt = new Date(
      now.getTime() + policyOf(order).autoCompleteDays * 24 * HOUR_MS,
    );

    // Chỉ ghi khi đơn vẫn PAID: job hết hạn có thể vừa huỷ đơn sau lần đọc ở trên
    const shipped = await this.purchaseOrderModel.findOneAndUpdate(
      { _id: order._id, status: 'PAID' },
      {
        $set: {
          status: 'SHIPPING',
          shippedAt: now,
          shippingInfo: {
            carrierName: input.carrierName,
            trackingCode: input.trackingCode,
            photos: input.photos,
            shippedAt: now,
            note: input.note,
          },
          timer: { dueAt: autoConfirmDueAt },
        },
      },
      { new: true },
    );
    if (!shipped) {
      throw new AppError(409, 'ORDER_STATUS_CHANGED', 'Đơn hàng vừa thay đổi trạng thái. Vui lòng tải lại trang.');
    }

    // Thông báo cho Người mua
    notify({
      type: 'PURCHASE_ORDER',
      to: [shipped.buyerId.toString()],
      title: 'Đơn hàng đang được giao',
      body: `Người bán đã gửi đơn hàng ${shipped.code} qua ${input.carrierName}${input.trackingCode ? ` (Mã vận đơn: ${input.trackingCode})` : ''}. Vui lòng theo dõi nhận hàng.`,
      link: `/purchases/${shipped._id.toString()}`,
      actorId: actor.userId,
    });

    return this.toDto(shipped);
  }

  /**
   * Buyer xác nhận đã nhận được hàng (tải ảnh nhận hàng): SHIPPING -> DELIVERED
   */
  public async confirmDelivered(
    actor: RequestActor,
    orderId: string,
    input: ConfirmDeliveredInput = { photos: [] },
  ): Promise<PurchaseOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }

    const order = await this.purchaseOrderModel.findById(orderId);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    if (order.buyerId.toString() !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ người mua mới có quyền xác nhận đã giao hàng.');
    }

    if (order.status !== 'SHIPPING') {
      throw new AppError(
        400,
        'INVALID_ORDER_STATUS',
        `Chỉ có thể xác nhận đã giao khi đơn đang ở trạng thái SHIPPING (hiện tại: ${order.status}).`,
      );
    }

    // GB-20: người mua cũng phải có ảnh lúc nhận hàng
    if (input.photos.length === 0) {
      throw new AppError(400, 'RECEIPT_PHOTO_REQUIRED', 'Vui lòng tải lên ít nhất 1 ảnh nhận hàng.');
    }
    assertOwnPhotos(input.photos, actor.userId);

    const now = new Date();
    const delivered = await this.purchaseOrderModel.findOneAndUpdate(
      { _id: order._id, status: 'SHIPPING' },
      {
        $set: {
          status: 'DELIVERED',
          deliveredAt: now,
          receiptPhotos: input.photos,
          ...(input.note !== undefined ? { receiptNote: input.note } : {}),
        },
      },
      { new: true },
    );
    if (!delivered) {
      throw new AppError(
        409,
        'ORDER_STATUS_CHANGED',
        'Đơn hàng vừa thay đổi trạng thái. Vui lòng tải lại trang.',
      );
    }

    notify({
      type: 'PURCHASE_ORDER',
      to: [delivered.sellerId.toString()],
      title: 'Người mua đã nhận được hàng',
      body: `Đơn hàng ${delivered.code} đã được giao tới người mua và đang chờ xác nhận hài lòng.`,
      link: `/purchases/${delivered._id.toString()}`,
      actorId: actor.userId,
    });

    return this.toDto(delivered);
  }

  /**
   * Buyer bấm "Đã nhận & Hài lòng" (DELIVERED -> COMPLETED)
   * Chuyển tiền từ Escrow cho Seller (tiền hàng + phí giao, trừ 5% hoa hồng) + Đánh dấu tin Sold
   */
  public async confirmReceived(actor: RequestActor, orderId: string): Promise<PurchaseOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }

    const now = new Date();

    const updatedOrder = await withTransaction(async (session: ClientSession) => {
      const order = await this.purchaseOrderModel.findById(orderId).session(session);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
      }

      if (order.buyerId.toString() !== actor.userId) {
        throw new AppError(403, 'FORBIDDEN', 'Chỉ người mua mới có quyền xác nhận đã nhận hàng.');
      }

      // UC14 bước 3, GB-20: ảnh nhận hàng (bước Đã giao) có trước, rồi mới xác nhận và trả tiền
      if (order.status === 'SHIPPING') {
        throw new AppError(
          400,
          'RECEIPT_PHOTO_REQUIRED',
          'Vui lòng tải ảnh nhận hàng và xác nhận đã giao trước khi hoàn tất đơn.',
        );
      }

      if (order.status !== 'DELIVERED') {
        throw new AppError(
          400,
          'INVALID_ORDER_STATUS',
          `Chỉ có thể xác nhận nhận hàng khi đơn đang ở trạng thái DELIVERED (hiện tại: ${order.status}).`,
        );
      }

      await this.settleToSeller(order, session, now, false);
      return order;
    });

    const sellerNetAmount = updatedOrder.settlement?.sellerReceived ?? updatedOrder.price;

    // 5. Gửi thông báo sau khi commit transaction thành công
    notify({
      type: 'PURCHASE_ORDER',
      to: [updatedOrder.sellerId.toString()],
      title: 'Đơn hàng hoàn tất - Tiền đã vào ví',
      body: `Người mua đã xác nhận nhận hàng đơn ${updatedOrder.code}. Số tiền ${sellerNetAmount.toLocaleString('vi-VN')} đ đã được cộng vào ví của bạn.`,
      link: `/purchases/${updatedOrder._id.toString()}`,
      actorId: actor.userId,
    });

    // UC14 bước 5: báo cả hai bên. Không truyền actorId, vì notify() bỏ qua người gây ra sự kiện (DEF-IT-42)
    notify({
      type: 'PURCHASE_ORDER',
      to: [actor.userId],
      title: 'Đơn mua đã hoàn tất',
      body: `Cảm ơn bạn đã xác nhận nhận hàng đơn ${updatedOrder.code}. Giao dịch đã kết thúc thành công!`,
      link: `/purchases/${updatedOrder._id.toString()}`,
    });

    return this.toDto(updatedOrder);
  }

  /**
   * Job hẹn giờ (jobs/purchase-order-timer.job.ts): xử lý các đơn đã tới hạn.
   * - PAID quá 48 giờ chưa gửi → huỷ, hoàn toàn bộ tiền cho người mua, mở bán lại tin.
   * - SHIPPING quá 7 ngày, người mua không xác nhận hay khiếu nại → tự hoàn tất, trả tiền người bán.
   * Mỗi đơn chạy trong transaction riêng và đọc lại trạng thái, nên chạy lại hay chạy trùng với
   * thao tác của người dùng cũng không xử lý một đơn hai lần.
   */
  public async runDueTimers(
    now: Date = new Date(),
    limit = 100,
  ): Promise<{ cancelled: number; autoCompleted: number; failed: number }> {
    const due = await this.purchaseOrderModel
      .find({
        status: { $in: ['PAID', 'SHIPPING', 'DELIVERED'] },
        'timer.dueAt': { $lte: now },
        // Đơn Admin đang giữ tiền (báo cáo UC28) chờ Admin bỏ giữ, không tự hoàn tất
        payoutHold: { $exists: false },
      })
      .sort({ 'timer.dueAt': 1 })
      .limit(limit)
      .select({ _id: 1, status: 1 })
      .lean();

    const result = { cancelled: 0, autoCompleted: 0, failed: 0 };
    for (const item of due) {
      try {
        if (item.status === 'PAID') {
          if (await this.cancelUnshipped(item._id, now)) result.cancelled += 1;
        } else if (await this.autoComplete(item._id, now)) {
          result.autoCompleted += 1;
        }
      } catch (error) {
        result.failed += 1;
        console.error(`[purchase-order-timer] order ${item._id.toString()} failed.`, error);
      }
    }
    return result;
  }

  /**
   * Người mua hoặc người bán hủy đơn chưa gửi hàng (PAID -> CANCELLED). Người mua luôn được hoàn 100%.
   * Người mua hủy thì tin được mở bán lại; người bán hủy thì tin vẫn ẩn để người bán tự hiện lại.
   */
  public async cancel(
    actor: RequestActor,
    orderId: string,
    input: CancelPurchaseInput,
  ): Promise<PurchaseOrderDto> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }

    const order = await this.purchaseOrderModel.findById(orderId).lean();
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    let by: PurchaseCancelActor;
    if (order.buyerId.toString() === actor.userId) by = 'BUYER';
    else if (order.sellerId.toString() === actor.userId) by = 'SELLER';
    else throw new AppError(403, 'FORBIDDEN', 'Chỉ người mua hoặc người bán mới có quyền hủy đơn này.');

    const decision = decidePurchaseCancel(order);
    if (!decision.allowed) {
      throw new AppError(409, decision.code, decision.message);
    }

    const cancelled = await this.cancelPaidOrder(
      order._id,
      { by, userId: actor.userId, reason: input.reason, reopenListing: by === 'BUYER' },
      new Date(),
    );
    if (!cancelled) {
      throw new AppError(409, 'INVALID_PURCHASE_TRANSITION', 'Trạng thái đơn mua không hợp lệ hoặc đã thay đổi.');
    }

    // Người hủy thấy kết quả ngay trên màn hình; notify() cũng không báo cho actorId
    const refund = (cancelled.pricing?.totalPayable ?? cancelled.price).toLocaleString('vi-VN');
    const link = `/purchases/${cancelled._id.toString()}`;
    if (by === 'BUYER') {
      notify({
        type: 'PURCHASE_ORDER',
        to: [cancelled.sellerId.toString()],
        title: 'Người mua đã hủy đơn',
        body: `Người mua đã hủy đơn ${cancelled.code}. Lý do: ${asSentence(input.reason)} Tiền đã hoàn cho người mua và tin được mở bán lại.`,
        link,
        actorId: actor.userId,
      });
    } else {
      notify({
        type: 'PURCHASE_ORDER',
        to: [cancelled.buyerId.toString()],
        title: 'Người bán đã hủy đơn - Đã hoàn tiền',
        body: `Người bán đã hủy đơn ${cancelled.code}. Lý do: ${asSentence(input.reason)} ToyFlow đã hoàn ${refund} đ vào ví của bạn.`,
        link,
        actorId: actor.userId,
      });
    }

    return this.toDto(cancelled);
  }

  /** PAID quá hạn gửi: hoàn tiền từ Escrow về ví người mua, huỷ đơn, mở bán lại tin. */
  private async cancelUnshipped(orderId: Types.ObjectId, now: Date): Promise<boolean> {
    const cancelled = await this.cancelPaidOrder(
      orderId,
      { by: 'SYSTEM', reason: 'Người bán không gửi hàng đúng hạn', reopenListing: true, dueBefore: now },
      now,
    );
    if (!cancelled) return false;

    const link = `/purchases/${cancelled._id.toString()}`;
    const refund = (cancelled.pricing?.totalPayable ?? cancelled.price).toLocaleString('vi-VN');
    const shipHours = formatHours(policyOf(cancelled).shipDeadlineHours);
    notify({
      type: 'PURCHASE_ORDER',
      to: [cancelled.buyerId.toString()],
      title: 'Đơn mua đã huỷ - Đã hoàn tiền',
      body: `Người bán không gửi đơn ${cancelled.code} trong ${shipHours}. ToyFlow đã hoàn ${refund} đ vào ví của bạn.`,
      link,
    });
    notify({
      type: 'PURCHASE_ORDER',
      to: [cancelled.sellerId.toString()],
      title: 'Đơn bán đã bị huỷ',
      body: `Đơn ${cancelled.code} đã tự huỷ vì quá ${shipHours} chưa gửi hàng. Tiền đã hoàn cho người mua và tin được mở bán lại.`,
      link,
    });
    return true;
  }

  /**
   * Admin hoàn toàn bộ tiền cho người mua khi báo cáo đúng (hàng nhầm, hỏng, không nhận được; UC29).
   * Chỉ đơn đã gửi, chưa hoàn tất và đang bị giữ tiền. Tin vẫn ẩn để người bán tự hiện lại.
   * `audit` chạy trong cùng transaction. Trả null khi đơn không còn ở trạng thái đó.
   */
  public async refundHeldOrder(
    orderId: Types.ObjectId,
    input: {
      adminId: string;
      note: string;
      audit: (refund: number, session: ClientSession) => Promise<void>;
    },
  ): Promise<{ refund: number } | null> {
    const order = await this.cancelPaidOrder(
      orderId,
      { by: 'ADMIN', userId: input.adminId, reason: input.note, reopenListing: false, audit: input.audit },
      new Date(),
    );
    if (!order) return null;

    const refund = order.pricing?.totalPayable ?? order.price;
    const link = `/purchases/${order._id.toString()}`;
    notify({
      type: 'PURCHASE_ORDER',
      to: [order.buyerId.toString()],
      title: 'Admin đã hoàn tiền đơn mua',
      body: `ToyFlow đã hoàn ${refund.toLocaleString('vi-VN')} đ của đơn ${order.code} vào ví của bạn. Lý do: ${asSentence(input.note)}`,
      link,
      actorId: input.adminId,
    });
    notify({
      type: 'PURCHASE_ORDER',
      to: [order.sellerId.toString()],
      title: 'Đơn bán đã bị huỷ và hoàn tiền',
      body: `Admin đã huỷ đơn ${order.code} và hoàn toàn bộ tiền cho người mua. Lý do: ${asSentence(input.note)} Tin của bạn đang ẩn, bạn có thể hiện lại sau khi nhận lại đồ.`,
      link,
      actorId: input.adminId,
    });
    return { refund };
  }

  /**
   * Lõi hủy dùng chung cho job, người dùng và Admin: hoàn toàn bộ tiền từ Escrow về ví người mua, chuyển
   * đơn sang CANCELLED và gỡ khoá chống bán trùng của tin. Chỉ đơn còn PAID (Admin: đơn đã gửi đang bị giữ
   * tiền) mới được xử lý, đọc lại trong transaction, nên nhiều thao tác cùng lúc thì chỉ một bên thắng.
   * Trả null khi đơn không còn ở trạng thái đó (hoặc chưa tới hạn với job).
   */
  private async cancelPaidOrder(
    orderId: Types.ObjectId,
    opts: {
      by: PurchaseCancelSource;
      userId?: string | undefined;
      reason: string;
      /** true: tin về active để bán tiếp; false: tin vẫn ẩn (người bán hủy) */
      reopenListing: boolean;
      /** Job: chỉ hủy khi hạn gửi hàng đã qua */
      dueBefore?: Date | undefined;
      /** Admin: ghi nhật ký trong cùng transaction */
      audit?: ((refund: number, session: ClientSession) => Promise<void>) | undefined;
    },
    now: Date,
  ): Promise<HydratedDocument<IPurchaseOrder> | null> {
    return withTransaction(async (session: ClientSession) => {
      const filter: Record<string, unknown> =
        opts.by === 'ADMIN'
          ? { _id: orderId, status: { $in: ['SHIPPING', 'DELIVERED'] }, payoutHold: { $exists: true } }
          : { _id: orderId, status: 'PAID' };
      if (opts.dueBefore) filter['timer.dueAt'] = { $lte: opts.dueBefore };
      const order = await this.purchaseOrderModel.findOne(filter).session(session);
      if (!order) return null; // Người bán vừa gửi hàng, hoặc đơn đã được hủy

      const refund = order.pricing?.totalPayable ?? order.price;
      const [escrowWallet, buyerWallet] = await Promise.all([
        this.ledger.getOrCreateSystemWallet('escrow', session),
        this.ledger.getOrCreateUserWallet(order.buyerId.toString(), session),
      ]);
      const why =
        opts.by === 'SYSTEM'
          ? `người bán không gửi hàng trong ${formatHours(policyOf(order).shipDeadlineHours)}`
          : opts.by === 'BUYER'
            ? 'người mua hủy đơn'
            : opts.by === 'ADMIN'
              ? 'Admin hoàn tiền theo báo cáo'
              : 'người bán hủy đơn';
      await this.ledger.post(
        `purchase_order_refund_${order._id.toString()}`,
        { kind: 'purchase_order', id: order._id.toString() },
        [
          { walletId: escrowWallet.id, amount: -refund },
          { walletId: buyerWallet.id, amount: refund },
        ],
        session,
        `Hoàn tiền đơn mua đồ chơi #${order.code}: ${why}`,
      );

      order.status = 'CANCELLED';
      order.cancelledAt = now;
      order.cancellation = {
        by: opts.by,
        userId: opts.userId ? new Types.ObjectId(opts.userId) : undefined,
        reason: opts.reason,
      };
      order.timer = undefined;
      await order.save({ session });

      // Gỡ khoá chống bán trùng mà lúc mua đã đặt (hidden, quantity − 1). Người bán hủy thì tin vẫn ẩn.
      await this.toyModel.updateOne(
        { _id: order.toyId, status: 'hidden' },
        opts.reopenListing
          ? { $set: { status: 'active' }, $inc: { quantity: 1, bookingVersion: 1 } }
          : { $inc: { quantity: 1, bookingVersion: 1 } },
        { session },
      );
      await opts.audit?.(refund, session);
      return order;
    });
  }

  /** SHIPPING / DELIVERED quá 7 ngày không xác nhận, không khiếu nại, không bị Admin giữ tiền: tự hoàn tất và trả tiền người bán. */
  private async autoComplete(orderId: Types.ObjectId, now: Date): Promise<boolean> {
    const completed = await withTransaction(async (session: ClientSession) => {
      const order = await this.purchaseOrderModel
        .findOne({
          _id: orderId,
          status: { $in: ['SHIPPING', 'DELIVERED'] },
          'timer.dueAt': { $lte: now },
          payoutHold: { $exists: false },
        })
        .session(session);
      if (!order) return null; // Người mua vừa xác nhận, đơn đang khiếu nại, hoặc Admin vừa giữ tiền
      await this.settleToSeller(order, session, now, true);
      return order;
    });
    if (!completed) return false;

    const link = `/purchases/${completed._id.toString()}`;
    const amount = (completed.settlement?.sellerReceived ?? 0).toLocaleString('vi-VN');
    const days = policyOf(completed).autoCompleteDays;
    notify({
      type: 'PURCHASE_ORDER',
      to: [completed.sellerId.toString()],
      title: 'Đơn hàng tự hoàn tất - Tiền đã vào ví',
      body: `Đơn ${completed.code} đã quá ${days} ngày kể từ khi gửi mà người mua không xác nhận hay khiếu nại. ${amount} đ đã được cộng vào ví của bạn.`,
      link,
    });
    notify({
      type: 'PURCHASE_ORDER',
      to: [completed.buyerId.toString()],
      title: 'Đơn mua đã tự hoàn tất',
      body: `Đơn ${completed.code} đã tự hoàn tất sau ${days} ngày kể từ khi người bán gửi hàng.`,
      link,
    });
    return true;
  }

  /**
   * Quyết toán (trong transaction của người gọi): Escrow trả hết số người mua đã trả —
   * người bán nhận giá món + phí giao − hoa hồng, ToyFlow nhận hoa hồng. Đơn → COMPLETED, tin → đã bán.
   */
  private async settleToSeller(
    order: HydratedDocument<IPurchaseOrder>,
    session: ClientSession,
    now: Date,
    autoSettled: boolean,
  ): Promise<void> {
    const itemPrice = order.pricing?.itemPrice ?? order.price;
    const totalPayable = order.pricing?.totalPayable ?? order.price;
    const platformFee =
      order.pricing?.platformFee ?? Math.round(itemPrice * PURCHASE_PLATFORM_FEE_RATE);
    // Tính từ số đã trả để Escrow luôn về đúng 0, kể cả đơn cũ lưu sellerNet chưa gồm phí giao
    const sellerReceived = totalPayable - platformFee;

    const [escrowWallet, sellerWallet, platformWallet] = await Promise.all([
      this.ledger.getOrCreateSystemWallet('escrow', session),
      this.ledger.getOrCreateUserWallet(order.sellerId.toString(), session),
      this.ledger.getOrCreateSystemWallet('platform', session),
    ]);

    const ledgerEntries = [
      { walletId: escrowWallet.id, amount: -totalPayable },
      { walletId: sellerWallet.id, amount: sellerReceived },
    ];
    if (platformFee > 0) {
      ledgerEntries.push({ walletId: platformWallet.id, amount: platformFee });
    }

    await this.ledger.post(
      `purchase_order_settle_${order._id.toString()}`,
      { kind: 'purchase_order', id: order._id.toString() },
      ledgerEntries,
      session,
      `Quyết toán đơn mua đồ chơi #${order.code} cho người bán (gồm phí giao, đã trừ phí sàn ${ratePercent(order.pricing?.platformFeeRate ?? PURCHASE_PLATFORM_FEE_RATE)})`,
    );

    order.status = 'COMPLETED';
    order.completedAt = now;
    order.settlement = { settledAt: now, sellerReceived, platformFee, autoSettled };
    order.timer = undefined;
    await order.save({ session });

    // Tin đã bán: không mở lại được (phần tin đăng hiển thị "Đã bán" từ đơn COMPLETED)
    await this.toyModel.updateOne(
      { _id: order.toyId },
      { $set: { status: 'hidden', quantity: 0 } },
      { session },
    );
  }

  private toDto(doc: IPurchaseOrder): PurchaseOrderDto {
    let parsedItemDetails: { title: string; condition?: string; image?: string } = { title: 'Đồ chơi' };
    try {
      if (typeof doc.itemDetails === 'string') {
        parsedItemDetails = JSON.parse(doc.itemDetails);
      }
    } catch {
      parsedItemDetails = { title: doc.itemDetails || 'Đồ chơi' };
    }

    const deliveryInfo = doc.deliveryInfo
      ? {
          recipientName: doc.deliveryInfo.recipientName,
          recipientPhone: doc.deliveryInfo.recipientPhone,
          province: doc.deliveryInfo.province,
          district: doc.deliveryInfo.district,
          ward: doc.deliveryInfo.ward,
          street: doc.deliveryInfo.street,
          notes: doc.deliveryInfo.notes,
        }
      : undefined;

    const shippingInfo = doc.shippingInfo
      ? {
          carrierName: doc.shippingInfo.carrierName,
          trackingCode: doc.shippingInfo.trackingCode,
          photos: doc.shippingInfo.photos?.map((p) => ({ url: p.url, publicId: p.publicId })),
          shippedAt: doc.shippingInfo.shippedAt?.toISOString(),
          note: doc.shippingInfo.note,
        }
      : undefined;

    const settlement = doc.settlement
      ? {
          settledAt: doc.settlement.settledAt.toISOString(),
          sellerReceived: doc.settlement.sellerReceived,
          platformFee: doc.settlement.platformFee,
          autoSettled: doc.settlement.autoSettled,
        }
      : undefined;

    return {
      id: doc._id.toString(),
      code: doc.code,
      buyerId: doc.buyerId.toString(),
      sellerId: doc.sellerId.toString(),
      toyId: doc.toyId.toString(),
      itemDetails: parsedItemDetails,
      deliveryMethod: doc.deliveryMethod,
      deliveryInfo,
      shippingInfo,
      pricing: doc.pricing ?? {
        itemPrice: doc.price,
        shippingFee: 0,
        platformFee: 0,
        totalPayable: doc.price,
        sellerNet: doc.price,
      },
      policy: doc.policy
        ? {
            shipDeadlineHours: doc.policy.shipDeadlineHours,
            autoCompleteDays: doc.policy.autoCompleteDays,
          }
        : undefined,
      status: doc.status,
      paidAt: doc.paidAt?.toISOString(),
      shippedAt: doc.shippedAt?.toISOString(),
      deliveredAt: doc.deliveredAt?.toISOString(),
      receiptPhotos: doc.receiptPhotos?.map((p) => ({ url: p.url, publicId: p.publicId })),
      receiptNote: doc.receiptNote,
      completedAt: doc.completedAt?.toISOString(),
      cancelledAt: doc.cancelledAt?.toISOString(),
      cancellation: doc.cancellation
        ? { by: doc.cancellation.by, reason: doc.cancellation.reason }
        : undefined,
      settlement,
      payoutHold:
        doc.payoutHold && doc.status !== 'COMPLETED' && doc.status !== 'CANCELLED'
          ? { heldAt: doc.payoutHold.heldAt.toISOString(), note: doc.payoutHold.note }
          : undefined,
      timer: doc.timer?.dueAt ? { dueAt: doc.timer.dueAt.toISOString() } : undefined,
      history: historyOf(doc),
      createdAt: doc.createdAt?.toISOString?.() ?? new Date().toISOString(),
    };
  }
}
