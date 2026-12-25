import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import { buildChildAdvisorRequest, type ChildProfile } from '../child-profile-api'
import { ChildProfilesCard } from './child-profiles-card'

const MOCK_CATEGORIES = [
  { id: '66a000000000000000000001', name: 'Đồ chơi STEM', slug: 'do-choi-stem', parentId: null },
  { id: '66a000000000000000000002', name: 'Lắp ráp xếp hình', slug: 'lap-rap-xep-hinh', parentId: null },
]

const CHILD_BO: ChildProfile = {
  id: '66c000000000000000000001',
  nickname: 'Bé Bo',
  relationship: 'child',
  birthYear: 2022,
  birthMonth: 5,
  ageYears: 4,
  ageMonths: 55,
  ageLabel: '4 tuổi',
  ageGroup: { minAge: 3, maxAge: 6, label: '3 - 6 tuổi (Mẫu giáo)' },
  needsSmallPartsCaution: false,
  gender: 'boy',
  avatarKey: 'dino',
  favoriteCategories: [
    { id: '66a000000000000000000001', name: 'Đồ chơi STEM', slug: 'do-choi-stem' },
    { id: '66a000000000000000000002', name: 'Lắp ráp xếp hình', slug: 'lap-rap-xep-hinh' },
  ],
  preferredListingType: 'rent',
  maxBudget: 120_000,
  notes: 'Thích khủng long',
  isDefault: true,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
}

const CHILD_NA: ChildProfile = {
  ...CHILD_BO,
  id: '66c000000000000000000002',
  nickname: 'Cháu Na',
  relationship: 'grandchild',
  birthYear: 2025,
  birthMonth: 6,
  ageYears: 1,
  ageMonths: 18,
  ageLabel: '1 tuổi',
  ageGroup: { minAge: 1, maxAge: 3, label: '1 - 3 tuổi (Mầm non)' },
  needsSmallPartsCaution: true,
  favoriteCategories: [],
  preferredListingType: 'any',
  maxBudget: undefined,
  notes: undefined,
  isDefault: false,
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="nav-location">{loc.pathname + loc.search}</div>
}

function mockHttpGet(profiles: ChildProfile[]) {
  return vi.spyOn(httpClient, 'get').mockImplementation(async (url: string) => {
    if (url === '/users/child-profiles') {
      return { data: { success: true, data: profiles } }
    }
    if (url === '/categories') {
      return { data: MOCK_CATEGORIES }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ChildProfilesCard', () => {
  it('hiển thị danh sách hồ sơ bé, cảnh báo < 3 tuổi và điều hướng đúng bộ lọc khi bấm Tìm đồ chơi cho bé', async () => {
    mockHttpGet([CHILD_BO, CHILD_NA])

    renderWithProviders(
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route path="/profile" element={<ChildProfilesCard onSaved={vi.fn()} />} />
          <Route path="/toys" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Bé Bo')).toBeInTheDocument()
    expect(screen.getByText('Cháu Na')).toBeInTheDocument()
    expect(screen.getByText(/Bé dưới 3 tuổi/i)).toBeInTheDocument()
    expect(screen.getByText('Đồ chơi STEM')).toBeInTheDocument()

    const findButtons = screen.getAllByRole('button', { name: /Tìm đồ chơi cho bé/i })
    await userEvent.click(findButtons[0]!)

    const nav = await screen.findByTestId('nav-location')
    expect(nav.textContent).toContain('/toys?')
    expect(nav.textContent).toContain('ageMin=4')
    expect(nav.textContent).toContain('ageMax=4')
    expect(nav.textContent).toContain('categoryIds=66a000000000000000000001%2C66a000000000000000000002')
    expect(nav.textContent).toContain('type=rent')
    expect(nav.textContent).toContain('maxPrice=120000')
  })

  it('tạo mới hồ sơ trẻ em qua modal và gọi onSaved', async () => {
    mockHttpGet([])
    const postSpy = vi
      .spyOn(httpClient, 'post')
      .mockResolvedValueOnce({ data: { success: true, data: CHILD_BO } })
    const onSaved = vi.fn()

    renderWithProviders(
      <MemoryRouter>
        <ChildProfilesCard onSaved={onSaved} />
      </MemoryRouter>,
    )

    await userEvent.click(await screen.findByRole('button', { name: /Thêm hồ sơ bé/i }))
    await userEvent.type(screen.getByPlaceholderText(/Bé Bo/i), 'Bé Bo')
    await userEvent.click(await screen.findByRole('button', { name: 'Đồ chơi STEM' }))
    await userEvent.click(screen.getByRole('button', { name: 'Lưu hồ sơ' }))

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect(postSpy).toHaveBeenCalledWith(
      '/users/child-profiles',
      expect.objectContaining({
        nickname: 'Bé Bo',
        favoriteCategoryIds: ['66a000000000000000000001'],
        isDefault: true,
      }),
    )
    expect(onSaved).toHaveBeenCalledWith('Đã thêm hồ sơ trẻ em.')
  })

  it('buildChildAdvisorRequest ẩn danh hoàn toàn tên bé và ghi chú riêng trước khi gửi AI', () => {
    const req = buildChildAdvisorRequest(CHILD_BO)
    expect(req.filters).toEqual({
      ageYears: 4,
      category: 'do-choi-stem',
      listingType: 'rent',
      maxPrice: 120_000,
      area: '',
    })
    expect(req.label).not.toContain('Bé Bo')
    expect(req.label).not.toContain('Thích khủng long')
  })

  // DEF-ST-120
  it('báo lỗi khi dấu chấm của ngân sách đặt sai, không lưu thành số khác', async () => {
    mockHttpGet([])
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValue({ data: { success: true, data: CHILD_BO } })
    const user = userEvent.setup()
    renderWithProviders(
      <MemoryRouter>
        <ChildProfilesCard onSaved={vi.fn()} />
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: /Thêm hồ sơ bé/i }))
    await user.type(screen.getByPlaceholderText(/Bé Bo/i), 'Bé Bo')
    const budget = screen.getByLabelText(/Ngân sách tối đa/i)
    await user.type(budget, '12.5.0')
    expect(budget).toHaveValue('12.5.0')
    await user.click(screen.getByRole('button', { name: 'Lưu hồ sơ' }))
    expect(await screen.findByText(/Dấu ngăn cách hàng nghìn chưa đúng/)).toBeInTheDocument()
    expect(postSpy).not.toHaveBeenCalled()

    await user.clear(budget)
    await user.type(budget, '1.250.000')
    await user.click(screen.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() =>
      expect(postSpy).toHaveBeenCalledWith('/users/child-profiles', expect.objectContaining({ maxBudget: 1_250_000 })),
    )
  })

  it('tự động thêm dấu chấm ngăn cách hàng nghìn khi nhập ngân sách và khi mở sửa hồ sơ', async () => {
    mockHttpGet([CHILD_BO])
    const postSpy = vi
      .spyOn(httpClient, 'post')
      .mockResolvedValueOnce({ data: { success: true, data: CHILD_BO } })
    const user = userEvent.setup()

    renderWithProviders(
      <MemoryRouter>
        <ChildProfilesCard onSaved={vi.fn()} />
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: 'Sửa hồ sơ Bé Bo' }))
    const editBudgetInput = screen.getByLabelText(/Ngân sách tối đa/i)
    expect(editBudgetInput).toHaveValue('120.000')
    await user.click(screen.getByRole('button', { name: 'Huỷ' }))

    await user.click(screen.getByRole('button', { name: /Thêm hồ sơ bé/i }))
    await user.type(screen.getByPlaceholderText(/Bé Bo/i), 'Bé Sóc')
    const budgetInput = screen.getByLabelText(/Ngân sách tối đa/i)
    await user.type(budgetInput, '100000')
    expect(budgetInput).toHaveValue('100.000')

    await user.click(screen.getByRole('button', { name: 'Lưu hồ sơ' }))
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1))
    expect(postSpy).toHaveBeenCalledWith(
      '/users/child-profiles',
      expect.objectContaining({
        nickname: 'Bé Sóc',
        maxBudget: 100_000,
      }),
    )
  })
})
