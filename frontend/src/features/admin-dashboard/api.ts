import { apiGet } from '../../services/http'
import type { AdminDashboardSummary } from './types'

export const adminDashboardApi = {
  summary: () => apiGet<AdminDashboardSummary>('/admin/dashboard'),
}
