import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClient } from '../../../services/http-client'
import { clearAuthTokens, saveAuthTokens } from '../../../services/token-storage'
import { renderWithProviders } from '../../../test/render'
import type { CatalogFilters } from '../../toy-catalog/toy-catalog-api'
import type { ChildProfile } from '../child-profile-api'
import { ChildProfileQuickBar } from './child-profile-quick-bar'

const signInAs = (role: 'USER' | 'ADMIN') => {
  const payload = btoa(JSON.stringify({ sub: '66b000000000000000000001', role }))
  saveAuthTokens({ accessToken: `x.${payload}.y`, refreshToken: 'refresh' }, false)
}

const CHILD_NA: ChildProfile = {
  id: '66c000000000000000000002',
  nickname: 'Cháu Na',
  relationship: 'grandchild',
  birthYear: 2025,
  birthMonth: 4,
  ageYears: 1,
  ageMonths: 20,
  ageLabel: '1 tuổi',
  ageGroup: { minAge: 1, maxAge: 3, label: '1 - 3 tuổi (Mầm non)' },
  needsSmallPartsCaution: true,
  gender: 'girl',
  avatarKey: 'unicorn',
  favoriteCategories: [
    { id: '66a000000000000000000001', name: 'Đồ chơi sơ sinh', slug: 'do-choi-so-sinh' },
  ],
  preferredListingType: 'rent',
  maxBudget: 60_000,
  isDefault: true,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
}

afterEach(() => {
  vi.restoreAllMocks()
  clearAuthTokens()
})

describe('ChildProfileQuickBar', () => {
  it('không gọi API và không hiển thị khi là khách hoặc Admin', () => {
    const getSpy = vi
      .spyOn(httpClient, 'get')
      .mockResolvedValue({ data: { success: true, data: [CHILD_NA] } })
    const baseFilters: CatalogFilters = { page: 1 }

    const { rerender } = renderWithProviders(
      <MemoryRouter>
        <ChildProfileQuickBar filters={baseFilters} onChange={vi.fn()} />
      </MemoryRouter>,
    )
    expect(getSpy).not.toHaveBeenCalled()
    expect(screen.queryByText(/Tìm nhanh cho bé/i)).not.toBeInTheDocument()

    signInAs('ADMIN')
    rerender(
      <MemoryRouter>
        <ChildProfileQuickBar filters={baseFilters} onChange={vi.fn()} />
      </MemoryRouter>,
    )
    expect(getSpy).not.toHaveBeenCalled()
  })

  it('hiển thị chip bé cho USER, bấm chọn áp dụng đúng bộ lọc và hiện nhắc an toàn cho bé < 3 tuổi', async () => {
    signInAs('USER')
    vi.spyOn(httpClient, 'get').mockResolvedValue({ data: { success: true, data: [CHILD_NA] } })
    const onChange = vi.fn()

    const { rerender } = renderWithProviders(
      <MemoryRouter>
        <ChildProfileQuickBar filters={{ page: 1 }} onChange={onChange} />
      </MemoryRouter>,
    )

    const chip = await screen.findByRole('button', { name: /Cháu Na/i })
    await userEvent.click(chip)

    expect(onChange).toHaveBeenCalledWith({
      ageMin: 1,
      ageMax: 1,
      categoryId: '66a000000000000000000001',
      categoryIds: undefined,
      type: 'rent',
      minPrice: undefined,
      maxPrice: 60_000,
    })

    // Khi bộ lọc đang khớp với hồ sơ Cháu Na -> chip bật aria-pressed & hiện nhắc an toàn < 3 tuổi
    rerender(
      <MemoryRouter>
        <ChildProfileQuickBar
          filters={{
            page: 1,
            ageMin: 1,
            ageMax: 1,
            categoryId: '66a000000000000000000001',
            type: 'rent',
            maxPrice: 60_000,
          }}
          onChange={onChange}
        />
      </MemoryRouter>,
    )

    expect(screen.getByRole('button', { name: /Cháu Na/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/an toàn cho trẻ dưới 3 tuổi/i)).toBeInTheDocument()

    // Bấm lại chip đang bật -> gỡ bộ lọc của bé
    await userEvent.click(screen.getByRole('button', { name: /Cháu Na/i }))
    expect(onChange).toHaveBeenLastCalledWith({
      ageMin: undefined,
      ageMax: undefined,
      categoryId: undefined,
      categoryIds: undefined,
      type: undefined,
      minPrice: undefined,
      maxPrice: undefined,
    })
  })
})
