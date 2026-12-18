import { useQuery } from '@tanstack/react-query'

import { adminDashboardApi } from './api'

export const adminDashboardKeys = {
  all: ['admin-dashboard'] as const,
  summary: () => [...adminDashboardKeys.all, 'summary'] as const,
}

// Read again every time the dashboard opens (R03 III.7.1.1 (2): refreshed on every page load).
export const useAdminDashboardSummary = () =>
  useQuery({
    queryKey: adminDashboardKeys.summary(),
    queryFn: adminDashboardApi.summary,
    refetchOnMount: 'always',
  })
