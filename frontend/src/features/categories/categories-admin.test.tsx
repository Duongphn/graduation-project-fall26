import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../test/render'
import { categoriesApi } from './api'
import { CategoryRowActions } from './components/CategoryRowActions'
import { CategoriesPage } from './pages/CategoriesPage'
import { categoryFormSchema, CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX } from './schemas'
import type { AdminCategory } from './types'

// UC25 – Admin adds / edits / hides toy categories: the form rules (the server decides
// duplicates), hide / show / delete per row (a category in use can only be hidden), and the list.

vi.mock('./api', () => ({
  categoriesApi: {
    listAdmin: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    hide: vi.fn(),
    show: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}))

const api = vi.mocked(categoriesApi)

const category = (overrides: Partial<AdminCategory> = {}): AdminCategory => ({
  id: '64b000000000000000000001',
  name: 'Đồ chơi gỗ',
  slug: 'do-choi-go',
  description: 'Gỗ tự nhiên',
  displayOrder: 1,
  status: 'active',
  toyCount: 0,
  canDelete: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

const valid = { name: 'Đồ chơi gỗ', description: '', displayOrder: null }
const issuesOf = (values: object) => {
  const result = categoryFormSchema.safeParse({ ...valid, ...values })
  return result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
})

describe('UC25 – category form rules', () => {
  it('accepts a valid category and keeps the order empty for a new one (goes last)', () => {
    expect(issuesOf({})).toEqual([])
  })

  it('normalises the name like the server: trims and collapses spaces', () => {
    const parsed = categoryFormSchema.parse({ ...valid, name: '   Đồ   chơi    gỗ  ' })
    expect(parsed.name).toBe('Đồ chơi gỗ')
  })

  it('asks for a name of 2 to 100 characters, counted after normalising', () => {
    expect(issuesOf({ name: '   A   ' })).toContainEqual({ path: 'name', message: 'Tên danh mục cần ít nhất 2 ký tự.' })
    expect(issuesOf({ name: 'x'.repeat(CATEGORY_NAME_MAX) })).toEqual([])
    expect(issuesOf({ name: 'x'.repeat(CATEGORY_NAME_MAX + 1) })).toContainEqual({
      path: 'name',
      message: `Tên danh mục tối đa ${CATEGORY_NAME_MAX} ký tự.`,
    })
  })

  it('limits the description to 500 characters', () => {
    expect(issuesOf({ description: 'x'.repeat(CATEGORY_DESCRIPTION_MAX) })).toEqual([])
    expect(issuesOf({ description: 'x'.repeat(CATEGORY_DESCRIPTION_MAX + 1) })).toContainEqual({
      path: 'description',
      message: `Mô tả tối đa ${CATEGORY_DESCRIPTION_MAX} ký tự.`,
    })
  })

  it.each([
    [-1, 'Thứ tự hiển thị không được âm.'],
    [1.5, 'Thứ tự hiển thị phải là số nguyên.'],
    [2_000_000, 'Thứ tự hiển thị quá lớn.'],
  ])('refuses the display order %s', (displayOrder, message) => {
    expect(issuesOf({ displayOrder })).toContainEqual({ path: 'displayOrder', message })
  })
})

describe('UC25 – row actions (hide-only if in use)', () => {
  const renderRow = (row: AdminCategory) => {
    const onEdit = vi.fn()
    renderWithProviders(<CategoryRowActions category={row} onEdit={onEdit} />)
    return { onEdit, user: userEvent.setup() }
  }

  it('opens the edit form for the row', async () => {
    const row = category()
    const { onEdit, user } = renderRow(row)
    await user.click(screen.getByRole('button', { name: /Sửa/ }))
    expect(onEdit).toHaveBeenCalledWith(row)
  })

  it('hides an active category after confirming, toys keep it', async () => {
    api.hide.mockResolvedValue({ data: category({ status: 'hidden' }), message: 'Đã ẩn danh mục.' })
    const { user } = renderRow(category())

    await user.click(screen.getByRole('button', { name: /Ẩn/ }))
    const confirm = await screen.findByRole('tooltip')
    expect(confirm).toHaveTextContent('Đồ chơi đã đăng vẫn giữ nguyên.')
    await user.click(within(confirm).getByRole('button', { name: 'Ẩn' }))

    // TanStack Query passes its own context as a 2nd argument: only the id matters
    await waitFor(() => expect(api.hide.mock.calls[0]?.[0]).toBe('64b000000000000000000001'))
    expect(await screen.findByText('Đã ẩn danh mục.')).toBeInTheDocument()
  })

  it('shows a hidden category again', async () => {
    api.show.mockResolvedValue({ data: category(), message: 'Đã hiện danh mục.' })
    const { user } = renderRow(category({ status: 'hidden' }))

    await user.click(screen.getByRole('button', { name: /Hiện/ }))
    await user.click(within(await screen.findByRole('tooltip')).getByRole('button', { name: 'Hiện lại' }))

    await waitFor(() => expect(api.show.mock.calls[0]?.[0]).toBe('64b000000000000000000001'))
    expect(api.hide).not.toHaveBeenCalled()
  })

  it('deletes an unused category after confirming', async () => {
    api.remove.mockResolvedValue({ data: null, message: 'Đã xoá danh mục.' })
    const { user } = renderRow(category({ canDelete: true }))

    await user.click(screen.getByRole('button', { name: /Xoá/ }))
    const confirm = await screen.findByRole('tooltip')
    expect(confirm).toHaveTextContent('"Đồ chơi gỗ" sẽ bị xoá vĩnh viễn.')
    await user.click(within(confirm).getByRole('button', { name: 'Xoá' }))

    await waitFor(() => expect(api.remove.mock.calls[0]?.[0]).toBe('64b000000000000000000001'))
  })

  it('does not let a category in use be deleted, only hidden', async () => {
    const { user } = renderRow(category({ toyCount: 5, canDelete: false }))

    const deleteButton = screen.getByRole('button', { name: /Xoá/ })
    expect(deleteButton).toBeDisabled()
    await user.click(deleteButton).catch(() => undefined)
    expect(screen.queryByText(/sẽ bị xoá vĩnh viễn/)).not.toBeInTheDocument()
    expect(api.remove).not.toHaveBeenCalled()
    expect(screen.getByRole('note', { name: 'Xoá: Danh mục đang có đồ chơi, chỉ có thể ẩn' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Ẩn/ })).toBeEnabled()
  })

  it('shows the server refusal (e.g. CATEGORY_IN_USE after a toy was posted meanwhile)', async () => {
    const { ApiError } = await import('../../services/api-error')
    api.remove.mockRejectedValue(new ApiError(409, 'CATEGORY_IN_USE', 'Danh mục đang có đồ chơi, chỉ có thể ẩn.'))
    const { user } = renderRow(category({ canDelete: true }))

    await user.click(screen.getByRole('button', { name: /Xoá/ }))
    await user.click(within(await screen.findByRole('tooltip')).getByRole('button', { name: 'Xoá' }))

    expect(await screen.findByText('Danh mục đang có đồ chơi, chỉ có thể ẩn.')).toBeInTheDocument()
  })
})

describe('UC25 – categories list', () => {
  const page = (items: AdminCategory[]) => ({
    items,
    pagination: { page: 1, limit: 100, totalItems: items.length, totalPages: 1, hasNextPage: false, hasPrevPage: false },
  })

  const renderPage = (url = '/admin/categories') => {
    const router = createMemoryRouter([{ path: '/admin/categories', element: <CategoriesPage /> }], { initialEntries: [url] })
    renderWithProviders(<RouterProvider router={router} />)
    return { router, user: userEvent.setup() }
  }

  it('lists each category with its slug, status, toy count and the in-use rule', async () => {
    api.listAdmin.mockResolvedValue(
      page([category(), category({ id: '64b000000000000000000002', name: 'Xe điều khiển', slug: 'xe-dieu-khien', status: 'hidden', toyCount: 7, canDelete: false })]),
    )
    renderPage()

    const row = (await screen.findByText('Xe điều khiển')).closest('tr') as HTMLElement
    expect(within(row).getByText('xe-dieu-khien')).toBeInTheDocument()
    expect(within(row).getByText('7')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /Hiện/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /Xoá/ })).toBeDisabled()
    expect(screen.getByText('2 danh mục')).toBeInTheDocument()
    expect(screen.getByText(/Danh mục đang có đồ chơi chỉ có thể ẩn, không thể xoá./)).toBeInTheDocument()
  })

  it('searches by name and filters by status through the list request', async () => {
    api.listAdmin.mockResolvedValue(page([category()]))
    const { router, user } = renderPage()
    await screen.findByText('Đồ chơi gỗ')

    await user.type(screen.getByRole('searchbox', { name: 'Tìm danh mục' }), '  gỗ  {Enter}')

    await waitFor(() => expect(api.listAdmin).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'gỗ' })))
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('gỗ')
  })

  it('opens the empty add form', async () => {
    api.listAdmin.mockResolvedValue(page([]))
    const { user } = renderPage()

    await user.click(await screen.findByRole('button', { name: /Thêm danh mục/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByPlaceholderText('Ví dụ: Đồ chơi gỗ')).toHaveValue('')
  })

  it('opens the edit form filled with the row', async () => {
    api.listAdmin.mockResolvedValue(page([category()]))
    const { user } = renderPage()

    const row = (await screen.findByText('Đồ chơi gỗ')).closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: /Sửa/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByPlaceholderText('Ví dụ: Đồ chơi gỗ')).toHaveValue('Đồ chơi gỗ')
  })
})
