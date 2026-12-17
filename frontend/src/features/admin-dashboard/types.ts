// GET /admin/dashboard: workload tiles of the Admin Dashboard (UC27, R03 III.7.1.1 (2)).
// Each count is the total of the list its tile opens (same filter on the server).
export interface AdminDashboardSummary {
  pendingToys: number
  pendingIdentityVerifications: number
  openDisputes: number
  pendingViolationReports: number
  pendingWithdrawals: number
}
