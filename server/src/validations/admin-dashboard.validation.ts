import { z } from './zod.js';

// GET /api/v1/admin/dashboard: workload tiles of the Admin Dashboard (R03 III.7.1.1 (2), UC27).
export const adminDashboardSummarySchema = z
  .object({
    pendingToys: z.number().int().min(0).openapi({
      description: 'Toy posts in Pending Review = total of GET /admin/toys?status=pending.',
    }),
    pendingIdentityVerifications: z.number().int().min(0).openapi({
      description:
        'Identity requests in Pending = total of GET /admin/identity-verifications?status=pending.',
    }),
    openDisputes: z.number().int().min(0).openapi({
      description: 'Rental disputes waiting for a decision = total of GET /admin/disputes?status=open.',
    }),
    pendingViolationReports: z.number().int().min(0).openapi({
      description: 'New violation reports = total of GET /admin/violation-reports?status=pending.',
    }),
    pendingWithdrawals: z.number().int().min(0).openapi({
      description: 'Withdrawals to pay out = total of GET /wallets/admin/withdrawals?status=pending.',
    }),
  })
  .openapi('AdminDashboardSummary', {
    example: {
      pendingToys: 4,
      pendingIdentityVerifications: 2,
      openDisputes: 1,
      pendingViolationReports: 3,
      pendingWithdrawals: 2,
    },
  });
export type AdminDashboardSummary = z.infer<typeof adminDashboardSummarySchema>;
