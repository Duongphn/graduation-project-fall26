import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { RentalPeriod } from './rental-parts'

describe('RentalPeriod', () => {
  it('đơn chưa nhận hàng: nói kỳ thuê bắt đầu khi nhận hàng', () => {
    renderWithProviders(<RentalPeriod days={3} />)
    expect(screen.getByText('Bắt đầu khi nhận hàng · 3 ngày')).toBeInTheDocument()
  })

  it('đơn đã có kỳ thuê: hiện khoảng ngày và số ngày', () => {
    renderWithProviders(<RentalPeriod period={{ startDate: '2026-12-10', endDate: '2026-12-12' }} days={3} />)
    expect(screen.getByText('Từ 2026-12-10 đến 2026-12-12, 3 ngày')).toBeInTheDocument()
  })
})
