import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '../../services/api-error'
import { renderHookWithProviders, renderWithProviders } from '../../test/render'
import { systemSettingsApi } from '../system-settings/api'
import { ToyReviews } from './components/toy-reviews'
import { DEFAULT_REVIEW_WINDOW_DAYS, useReviewWindowDays } from './reviews-api'

vi.mock('../../services/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http')>()),
  apiGet: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 5 }),
}))

// BUG-05: the review window comes from System Settings (GET /settings/public), 14 days by default.
describe('review window days', () => {
  const publicSettings = (reviewWindowDays?: number) =>
    vi.spyOn(systemSettingsApi, 'publicSettings').mockResolvedValue({
      withdrawal: { minAmount: 50_000, maxAmount: 20_000_000 },
      rental: {
        ownerResponseHours: 24,
        paymentHours: 12,
        maxDays: 30,
        shipHours: 48,
        receiptAutoConfirmHours: 48,
        renterComplaintHours: 24,
        settlementHours: 72,
        lateFeeMultiplier: 1.5,
        cancelFeeRate: 0.2,
      },
      ...(reviewWindowDays === undefined ? {} : { reviewWindowDays }),
    })

  beforeEach(() => {
    publicSettings(DEFAULT_REVIEW_WINDOW_DAYS)
  })
  afterEach(() => vi.restoreAllMocks())

  it('reads the number of days the server uses', async () => {
    publicSettings(10)
    const { result } = renderHookWithProviders(() => useReviewWindowDays())
    expect(result.current).toBe(14)
    await waitFor(() => expect(result.current).toBe(10))
  })

  it('keeps 14 days when the server does not send it', async () => {
    publicSettings()
    const { result, queryClient } = renderHookWithProviders(() => useReviewWindowDays())
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect(result.current).toBe(14)
  })

  it('keeps 14 days when the request fails', async () => {
    vi.spyOn(systemSettingsApi, 'publicSettings').mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'x'))
    const { result, queryClient } = renderHookWithProviders(() => useReviewWindowDays())
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect(result.current).toBe(14)
  })

  it('shows the configured days on a toy without reviews', async () => {
    publicSettings(7)
    renderWithProviders(<ToyReviews toyId="t1" />)
    expect(
      await screen.findByText('Món đồ này chưa có đánh giá. Người thuê được đánh giá trong 7 ngày sau khi trả đồ.'),
    ).toBeInTheDocument()
  })
})
