import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import type { WithdrawalLimits } from '../constants/system-settings.js';
import type { WalletLedgerPort } from '../interfaces/wallet.ports.js';
import { Dispute, PurchaseOrder, RentalOrder, User } from '../models/index.js';
import { adminAuditEntry, writeAuditLog } from '../repositories/audit-log.repository.js';
import { withTransaction } from '../repositories/transaction.js';
import type {
  AdminWithdrawalQueueFilter,
  WithdrawalRecord,
  WithdrawalRepository,
} from '../repositories/withdrawal.repository.js';
import type { RequestActor } from '../types/request-actor.js';
import type { AdminContext } from '../utils/admin-context.js';
import { AppError } from '../utils/app-error.js';
import { isDuplicateKeyError } from '../utils/mongo-errors.js';
import { notify } from '../utils/notify.js';
import { normalizeSearchText } from '../utils/text.js';
import type { AdminProcessWithdrawalBody, AdminWithdrawalListQuery } from '../validations/wallet.validation.js';
import { assertWalletNotFrozen } from './account-lock.service.js';
import { SystemSettingService } from './system-setting.service.js';
import { visiblePhone } from '../utils/phone.js';

export interface WithdrawalInput {
  amount: number;
  bankInfo: { bankName: string; accountNumber: string; accountHolderName: string };
}

/** Same fields as the lead's WithdrawalRequestDto */
export interface WithdrawalRequestDto {
  id: string;
  code?: string | undefined;
  userId: string;
  amount: number;
  bankInfo: WithdrawalInput['bankInfo'];
  status: WithdrawalRecord['status'];
  notes?: string | undefined;
  /** Bank reference the Admin entered when confirming the transfer (UC23) */
  bankReference?: string | undefined;
  /** When an Admin paid it out or refused it */
  processedAt?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

/** Same fields as the lead's AdminWithdrawalRequestDto: the request with its owner */
export interface AdminWithdrawalDto extends WithdrawalRequestDto {
  user: { id: string; fullName?: string | undefined; email?: string | undefined; phone?: string | undefined };
  processedBy?: string | undefined;
  checks: {
    isVerified: boolean;
    accountHolderMatched: boolean;
    hasOpenDispute: boolean;
  };
}

export interface PaginatedAdminWithdrawalsDto extends Omit<PaginatedWithdrawalsDto, 'items'> {
  items: AdminWithdrawalDto[];
}

/** Same fields as the lead's PaginatedWithdrawalsDto */
export interface PaginatedWithdrawalsDto {
  items: WithdrawalRequestDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

const pendingExists = () =>
  new AppError(
    409,
    'PENDING_WITHDRAWAL_EXISTS',
    'Bạn đang có một yêu cầu rút tiền đang chờ xử lý. Vui lòng đợi hoàn tất trước khi tạo yêu cầu mới.',
  );

/** Reads the withdrawal limits of System Settings (UC30); tests pass a fake. */
export interface WithdrawalLimitsProvider {
  getWithdrawalLimits(): Promise<WithdrawalLimits>;
}

const vnd = (value: number) => value.toLocaleString('vi-VN');

/** Same shape as a request validation error on the amount field. */
const invalidAmount = (message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu yêu cầu không hợp lệ.', [
    { field: 'amount', message },
  ]);

/** "0123456789" → "****6789" (the full number stays in the withdrawal request only) */
const maskAccount = (accountNumber: string) => `****${accountNumber.slice(-4)}`;

const toDto = (record: WithdrawalRecord): WithdrawalRequestDto => ({
  id: record._id.toString(),
  ...(record.code ? { code: record.code } : {}),
  userId: record.userId.toString(),
  amount: record.amount,
  bankInfo: {
    bankName: record.bankInfo.bankName,
    accountNumber: record.bankInfo.accountNumber,
    accountHolderName: record.bankInfo.accountHolderName,
  },
  status: record.status,
  ...(record.notes ? { notes: record.notes } : {}),
  ...(record.bankReference ? { bankReference: record.bankReference } : {}),
  ...(record.processedAt ? { processedAt: record.processedAt.toISOString() } : {}),
  createdAt: record.createdAt.toISOString(),
  updatedAt: record.updatedAt.toISOString(),
});

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A day picked in Vietnam (sent as YYYY-MM-DD or ISO with timezone) → its first / last instant */
const vietnamDayBound = (date: Date, end: boolean) => {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const day = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  return new Date(day - VIETNAM_OFFSET_MS + (end ? DAY_MS - 1 : 0));
};

/** Filters of the Admin queue (GET /wallets/admin/withdrawals); its count uses the same ones */
export type AdminWithdrawalFilterQuery = Pick<AdminWithdrawalListQuery, 'status' | 'startDate' | 'endDate'>;

const adminQueueFilter = (query: AdminWithdrawalFilterQuery): AdminWithdrawalQueueFilter => ({
  status: query.status && query.status !== 'all' ? query.status : undefined,
  from: query.startDate ? vietnamDayBound(query.startDate, false) : undefined,
  to: query.endDate ? vietnamDayBound(query.endDate, true) : undefined,
});

const notFound = () => new AppError(404, 'WITHDRAWAL_NOT_FOUND', 'Không tìm thấy yêu cầu rút tiền.');

const alreadyProcessed = (status: string) =>
  new AppError(
    409,
    'WITHDRAWAL_ALREADY_PROCESSED',
    `Yêu cầu rút tiền này đã được xử lý trước đó (trạng thái hiện tại: ${status}).`,
  );

type Owner = { fullName?: string; email?: string; phone?: string; verificationStatus?: string };

/**
 * UC18 Request withdrawal: the request is created pending and its amount moves from the user's
 * wallet to escrow in the same transaction (not enough balance → nothing is created).
 * Admin process withdrawal: the Admin transfers the money to the user's bank and marks the
 * request completed (escrow → external), or refuses it with a reason (escrow → back to the wallet).
 */
export class WithdrawalService {
  public constructor(
    private readonly withdrawals: WithdrawalRepository,
    private readonly ledger: WalletLedgerPort,
    private readonly now: () => Date = () => new Date(),
    private readonly limits: WithdrawalLimitsProvider = new SystemSettingService(),
  ) {}

  public async requestWithdrawal(actor: RequestActor, input: WithdrawalInput): Promise<WithdrawalRequestDto> {
    // A locked account's wallet is frozen: no money leaves it (account-lock.service)
    await assertWalletNotFrozen(actor.userId);

    const user = await User.findById(actor.userId).select('fullName verificationStatus').lean();
    if (!user || user.verificationStatus !== 'verified') {
      throw new AppError(403, 'USER_NOT_VERIFIED', 'Bạn cần xác minh danh tính trước khi gửi yêu cầu rút tiền.');
    }

    if (normalizeSearchText(input.bankInfo.accountHolderName) !== normalizeSearchText(user.fullName ?? '')) {
      throw new AppError(
        400,
        'ACCOUNT_HOLDER_MISMATCH',
        'Tên chủ tài khoản ngân hàng phải trùng với họ tên trên hồ sơ đã xác minh.',
      );
    }

    if (await this.hasOpenDispute(actor.userId)) {
      throw new AppError(
        409,
        'OPEN_DISPUTE_EXISTS',
        'Không thể yêu cầu rút tiền khi bạn đang có khiếu nại chưa được giải quyết.',
      );
    }

    // Limits in force when the request is created (UC30, GB-38); a pending request keeps its amount
    const { minAmount, maxAmount } = await this.limits.getWithdrawalLimits();
    if (input.amount < minAmount) throw invalidAmount(`Số tiền rút tối thiểu là ${vnd(minAmount)} VNĐ.`);
    if (input.amount > maxAmount) {
      throw invalidAmount(`Số tiền rút tối đa cho một lần là ${vnd(maxAmount)} VNĐ.`);
    }

    if (await this.withdrawals.hasPending(actor.userId)) throw pendingExists();

    // Wallets are created before the transaction: a duplicate-key upsert inside it would abort it
    const [userWallet, escrowWallet] = await Promise.all([
      this.ledger.getOrCreateUserWallet(actor.userId),
      this.ledger.getOrCreateSystemWallet('escrow'),
    ]);
    const id = new Types.ObjectId();
    const code = `WD${this.now().getTime()}${randomInt(100, 1000)}`;

    try {
      const created = await withTransaction(async (session) => {
        const record = await this.withdrawals.create(
          { id, code, userId: actor.userId, amount: input.amount, bankInfo: input.bankInfo },
          session,
        );
        // Throws 409 INSUFFICIENT_BALANCE when the available balance is too low (the request is rolled back)
        await this.ledger.post(
          `withdrawal:${id.toString()}:hold`,
          { kind: 'withdrawal', id: id.toString() },
          [
            { walletId: userWallet.id, amount: -input.amount },
            { walletId: escrowWallet.id, amount: input.amount },
          ],
          session,
          `Rút tiền về ${input.bankInfo.bankName} ${maskAccount(input.bankInfo.accountNumber)} (${code})`,
        );
        return record;
      });
      await this.notifyAdminsNewWithdrawal(created, user.fullName, actor.userId);
      return toDto(created);
    } catch (error) {
      // Two requests at once: the one_pending_per_user index refuses the second
      if (isDuplicateKeyError(error)) throw pendingExists();
      throw error;
    }
  }

  public async listMyWithdrawals(
    actor: RequestActor,
    query: { page: number; limit: number },
  ): Promise<PaginatedWithdrawalsDto> {
    const { items, total } = await this.withdrawals.listByUser(actor.userId, query.page, query.limit);
    const totalPages = Math.ceil(total / query.limit) || 1;
    return {
      items: items.map(toDto),
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPrevPage: query.page > 1,
    };
  }
  /** GET /wallets/admin/withdrawals: the queue with each request's owner */
  public async listForAdmin(query: AdminWithdrawalListQuery): Promise<PaginatedAdminWithdrawalsDto> {
    const { items, total } = await this.withdrawals.listForAdmin({
      page: query.page,
      limit: query.limit,
      ...adminQueueFilter(query),
    });
    const [owners, openDisputeUserIds] = await Promise.all([
      this.ownersOf(items),
      this.usersWithOpenDisputes(items.map((item) => item.userId.toString())),
    ]);
    const totalPages = Math.ceil(total / query.limit) || 1;
    return {
      items: items.map((item) => this.toAdminDto(item, owners, openDisputeUserIds)),
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPrevPage: query.page > 1,
    };
  }

  /** Total of the Admin queue for these filters, as listForAdmin counts it (Admin Dashboard tile) */
  public async countQueueForAdmin(query: AdminWithdrawalFilterQuery): Promise<number> {
    return this.withdrawals.countForAdmin(adminQueueFilter(query));
  }

  /** GET /wallets/admin/withdrawals/counts: requests per status (tabs, menu badge) */
  public async countsForAdmin(): Promise<Record<'pending' | 'completed' | 'rejected', number>> {
    const counts = await this.withdrawals.countByStatus();
    return { pending: counts.pending ?? 0, completed: counts.completed ?? 0, rejected: counts.rejected ?? 0 };
  }

  /**
   * PATCH /wallets/admin/withdrawals/:id/process. Only a pending request can be processed.
   * - completed (or approved): the Admin has transferred the money; escrow → external.
   *   Refused while the owner's account is locked (frozen wallet: no money leaves it).
   * - rejected: the amount goes back to the user's wallet; the reason is shown to the user.
   * The status change, the ledger posting and the audit row are one transaction, and the status
   * changes only from 'pending', so the money moves once even when two Admins act together.
   */
  public async processByAdmin(
    context: AdminContext,
    id: string,
    input: AdminProcessWithdrawalBody,
  ): Promise<AdminWithdrawalDto> {
    if (!Types.ObjectId.isValid(id)) throw notFound();
    const existing = await this.withdrawals.findById(id);
    if (!existing) throw notFound();
    if (existing.status !== 'pending') throw alreadyProcessed(existing.status);

    const status: 'completed' | 'rejected' = input.status === 'rejected' ? 'rejected' : 'completed';
    const userId = existing.userId.toString();
    if (status === 'completed') {
      await assertWalletNotFrozen(userId);
      if (await this.hasOpenDispute(userId)) {
        throw new AppError(
          409,
          'OPEN_DISPUTE_EXISTS',
          'Không thể duyệt rút tiền khi người dùng đang có khiếu nại chưa được giải quyết.',
        );
      }
    }

    const notes = input.notes?.trim() || undefined;
    const bankReference = status === 'completed' ? input.bankReference?.trim() || undefined : undefined;
    const code = existing.code ?? id;
    const account = `${existing.bankInfo.bankName} ${maskAccount(existing.bankInfo.accountNumber)}`;

    // Wallets are created before the transaction: a duplicate-key upsert inside it would abort it
    const [escrowWallet, targetWallet] = await Promise.all([
      this.ledger.getOrCreateSystemWallet('escrow'),
      status === 'completed'
        ? this.ledger.getOrCreateSystemWallet('external')
        : this.ledger.getOrCreateUserWallet(userId),
    ]);

    const processed = await withTransaction(async (session) => {
      const claimed = await this.withdrawals.claimPending(
        id,
        { status, processedBy: context.actor.actorId, processedAt: this.now(), notes, bankReference },
        session,
      );
      if (!claimed) return null;

      await this.ledger.post(
        `withdrawal:${id}:${status === 'completed' ? 'payout' : 'refund'}`,
        { kind: 'withdrawal', id },
        [
          { walletId: escrowWallet.id, amount: -existing.amount },
          { walletId: targetWallet.id, amount: existing.amount },
        ],
        session,
        status === 'completed'
          ? `Đã chuyển tiền rút về ${account} (${code}, mã giao dịch ${bankReference})`
          : `Hoàn tiền lệnh rút ${code} bị từ chối${notes ? `: ${notes}` : ''}`,
      );
      await writeAuditLog(
        adminAuditEntry(
          context,
          status === 'completed' ? 'withdrawal.complete' : 'withdrawal.reject',
          { kind: 'WITHDRAWAL_REQUEST', id },
          { code, amount: existing.amount, userId, ...(notes ? { notes } : {}), ...(bankReference ? { bankReference } : {}) },
        ),
        session,
      );
      return claimed;
    });
    // Another Admin processed it between the read above and the transaction
    if (!processed) throw alreadyProcessed((await this.withdrawals.findById(id))?.status ?? 'unknown');

    const amount = `${existing.amount.toLocaleString('vi-VN')} đ`;
    notify({
      type: 'WALLET',
      to: [userId],
      link: '/wallet',
      actorId: context.actor.actorId,
      ...(status === 'completed'
        ? {
            title: 'Yêu cầu rút tiền thành công',
            body: `ToyFlow đã chuyển ${amount} về tài khoản ${account} (lệnh ${code}).`,
          }
        : {
            title: 'Yêu cầu rút tiền bị từ chối',
            body: `Lệnh rút ${amount} (${code}) bị từ chối. Lý do: ${notes ?? 'Không hợp lệ'}. Số tiền đã được hoàn lại vào ví của bạn.`,
          }),
    });

    return this.toAdminDto(
      processed,
      await this.ownersOf([processed]),
      await this.usersWithOpenDisputes([userId]),
    );
  }

  private async hasOpenDispute(userId: string): Promise<boolean> {
    const uid = new Types.ObjectId(userId);
    const [dispute, rental, purchase] = await Promise.all([
      Dispute.exists({
        status: { $in: ['open', 'under_review'] },
        $or: [{ claimantId: uid }, { respondentId: uid }],
      }),
      RentalOrder.exists({
        status: 'DISPUTING',
        $or: [{ renterId: uid }, { ownerId: uid }],
      }),
      PurchaseOrder.exists({
        status: 'DISPUTING',
        $or: [{ buyerId: uid }, { sellerId: uid }],
      }),
    ]);
    return Boolean(dispute || rental || purchase);
  }

  private async usersWithOpenDisputes(userIds: string[]): Promise<Set<string>> {
    const unique = [...new Set(userIds)].filter((id) => Types.ObjectId.isValid(id));
    if (unique.length === 0) return new Set();
    const oids = unique.map((id) => new Types.ObjectId(id));
    const [disputes, rentals, purchases] = await Promise.all([
      Dispute.find({
        status: { $in: ['open', 'under_review'] },
        $or: [{ claimantId: { $in: oids } }, { respondentId: { $in: oids } }],
      })
        .select('claimantId respondentId')
        .lean(),
      RentalOrder.find({
        status: 'DISPUTING',
        $or: [{ renterId: { $in: oids } }, { ownerId: { $in: oids } }],
      })
        .select('renterId ownerId')
        .lean(),
      PurchaseOrder.find({
        status: 'DISPUTING',
        $or: [{ buyerId: { $in: oids } }, { sellerId: { $in: oids } }],
      })
        .select('buyerId sellerId')
        .lean(),
    ]);
    const result = new Set<string>();
    const targetSet = new Set(unique);
    for (const d of disputes) {
      if (targetSet.has(d.claimantId.toString())) result.add(d.claimantId.toString());
      if (targetSet.has(d.respondentId.toString())) result.add(d.respondentId.toString());
    }
    for (const r of rentals) {
      if (targetSet.has(r.renterId.toString())) result.add(r.renterId.toString());
      if (targetSet.has(r.ownerId.toString())) result.add(r.ownerId.toString());
    }
    for (const p of purchases) {
      if (targetSet.has(p.buyerId.toString())) result.add(p.buyerId.toString());
      if (targetSet.has(p.sellerId.toString())) result.add(p.sellerId.toString());
    }
    return result;
  }

  private async notifyAdminsNewWithdrawal(
    record: WithdrawalRecord,
    fullName: string | undefined,
    actorId: string,
  ): Promise<void> {
    try {
      const admins = await User.find({ role: 'ADMIN', status: 'ACTIVE' }).select('_id').lean();
      if (admins.length === 0) return;
      const code = record.code ?? record._id.toString();
      const amount = `${record.amount.toLocaleString('vi-VN')} đ`;
      notify({
        type: 'WALLET',
        to: admins.map((a) => a._id.toString()),
        title: 'Yêu cầu rút tiền mới',
        body: `${fullName ?? 'Người dùng'} vừa yêu cầu rút ${amount} (lệnh ${code}).`,
        link: '/admin/withdrawals',
        actorId,
      });
    } catch {
      // Failed notification must not fail withdrawal creation
    }
  }

  private async ownersOf(items: WithdrawalRecord[]): Promise<Map<string, Owner>> {
    const ids = [...new Set(items.map((item) => item.userId.toString()))];
    if (ids.length === 0) return new Map();
    const users = (await User.find({ _id: { $in: ids } })
      .select('fullName email phone verificationStatus')
      .lean()) as unknown as Array<Owner & { _id: Types.ObjectId }>;
    return new Map(users.map(({ _id, ...owner }) => [_id.toString(), owner]));
  }

  private toAdminDto(
    record: WithdrawalRecord,
    owners: Map<string, Owner>,
    openDisputeUserIds: Set<string>,
  ): AdminWithdrawalDto {
    const uid = record.userId.toString();
    const owner = owners.get(uid);
    const isVerified = owner?.verificationStatus === 'verified';
    const accountHolderMatched = Boolean(
      owner?.fullName && normalizeSearchText(record.bankInfo.accountHolderName) === normalizeSearchText(owner.fullName),
    );
    const hasOpenDispute = openDisputeUserIds.has(uid);
    return {
      ...toDto(record),
      user: {
        id: uid,
        ...(owner?.fullName ? { fullName: owner.fullName } : {}),
        ...(owner?.email ? { email: owner.email } : {}),
        ...(visiblePhone(owner?.phone) ? { phone: visiblePhone(owner?.phone) } : {}),
      },
      checks: {
        isVerified,
        accountHolderMatched,
        hasOpenDispute,
      },
      ...(record.processedBy ? { processedBy: record.processedBy.toString() } : {}),
    };
  }
}
