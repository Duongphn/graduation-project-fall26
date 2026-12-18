import type { AdminDashboardSummary } from '../validations/admin-dashboard.validation.js';
import { countQueue as countIdentityQueue } from './identity-review.service.js';
import type { RentalDisputeService } from './rental-dispute.service.js';
import { countQueue as countToyQueue } from './toy-moderation.service.js';
import { countReports } from './violation-report-admin.service.js';
import type { WithdrawalService } from './withdrawal.service.js';

export interface AdminDashboardDeps {
  disputes: Pick<RentalDisputeService, 'count'>;
  withdrawals: Pick<WithdrawalService, 'countQueueForAdmin'>;
}

/**
 * Workload tiles of the Admin Dashboard (R03 III.7.1.1 (2), UC27). Each count calls the count
 * function that sits next to the list the tile opens and shares its filter, so a tile always shows
 * the total of its list with the tile's tab (pending / open) and no other filter.
 */
export class AdminDashboardService {
  public constructor(private readonly deps: AdminDashboardDeps) {}

  public async summary(): Promise<AdminDashboardSummary> {
    const [
      pendingToys,
      pendingIdentityVerifications,
      openDisputes,
      pendingViolationReports,
      pendingWithdrawals,
    ] = await Promise.all([
      countToyQueue({ status: 'pending' }),
      countIdentityQueue('pending'),
      this.deps.disputes.count('open'),
      countReports({ status: 'pending' }),
      this.deps.withdrawals.countQueueForAdmin({ status: 'pending' }),
    ]);
    return {
      pendingToys,
      pendingIdentityVerifications,
      openDisputes,
      pendingViolationReports,
      pendingWithdrawals,
    };
  }
}
