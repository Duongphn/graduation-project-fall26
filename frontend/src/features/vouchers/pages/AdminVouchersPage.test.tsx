import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { adminPaths } from '../../../routes/paths'
import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import { AdminVouchersPage } from './AdminVouchersPage'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)

const voucher = (overrides: Record<string, unknown> = {}) => ({
  id: 'v1',
  code: 'GIAM20',
  discountType: 'percentage',
  discountValue: 20,
  minOrderValue: 0,
  maxDiscount: 50_000,
  quantity: 10,
  usedCount: 3,
  remaining: 7,
  validFrom: '2020-01-01T00:00:00.000Z',
  validTo: '2099-12-31T00:00:00.000Z',
  status: 'active',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
})

const page = (items: unknown[]) =>
  Promise.resolve({
    data: {
      success: true,
      data: items,
      pagination: { page: 1, limit: 20, totalItems: items.length, totalPages: 1, hasNextPage: false, hasPrevPage: false },
    },
  })

beforeEach(() => {
  vi.clearAllMocks()
  get.mockImplementation(() =>
    page([
      voucher(),
      voucher({ id: 'v2', code: 'HETLUOT', discountType: 'fixed', discountValue: 15_000, usedCount: 5, quantity: 5, remaining: 0, status: 'used_up' }),
      voucher({ id: 'v3', code: 'TAMNGUNG', status: 'disabled' }),
    ]),
  )
})

const renderPage = (entry: string = adminPaths.vouchers) => {
  const router = createMemoryRouter([{ path: adminPaths.vouchers, element: <AdminVouchersPage /> }], {
    initialEntries: [entry],
  })
  renderWithProviders(<RouterProvider router={router} />)
  return userEvent.setup()
}

const rowOf = async (code: string) => (await screen.findByText(code)).closest('tr') as HTMLElement

describe('Admin quản lý voucher đơn thuê (UC36)', () => {
  it('liệt kê voucher với mức giảm, số lượt đã dùng và trạng thái Used Up', async () => {
    renderPage()

    const first = await rowOf('GIAM20')
    expect(within(first).getByText('20%, tối đa 50.000 ₫')).toBeInTheDocument()
    expect(within(first).getByText('3/10 · còn 7')).toBeInTheDocument()
    expect(within(first).getByText('Đang hoạt động')).toBeInTheDocument()
    expect(within(await rowOf('HETLUOT')).getByText('Hết lượt (Used Up)')).toBeInTheDocument()
    expect(within(await rowOf('TAMNGUNG')).getByRole('button', { name: 'Bật lại' })).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/admin/vouchers', { params: { page: 1, limit: 20 } })
  })

  it('lọc theo trạng thái trên URL được gửi lên server', async () => {
    renderPage(`${adminPaths.vouchers}?status=used_up`)

    await screen.findByText('GIAM20')
    expect(get).toHaveBeenCalledWith('/admin/vouchers', { params: { page: 1, limit: 20, status: 'used_up' } })
  })

  it('tắt voucher sau khi xác nhận', async () => {
    post.mockImplementation(() => Promise.resolve({ data: { success: true, data: voucher({ status: 'disabled' }) } }))
    const user = renderPage()

    await user.click(within(await rowOf('GIAM20')).getByRole('button', { name: 'Tắt' }))
    await user.click(await screen.findByRole('button', { name: 'Tắt voucher' }))

    await waitFor(() => expect(post).toHaveBeenCalledWith('/admin/vouchers/v1/disable', undefined))
  })

  it('bật lại voucher chỉ sau khi bấm Xác nhận', async () => {
    const patch = vi.mocked(httpClient.patch)
    patch.mockImplementation(() => Promise.resolve({ data: { success: true, data: voucher({ id: 'v3', code: 'TAMNGUNG' }) } }))
    const user = renderPage()

    await user.click(within(await rowOf('TAMNGUNG')).getByRole('button', { name: 'Bật lại' }))
    expect(await screen.findAllByText('Bật lại voucher TAMNGUNG?')).not.toHaveLength(0)
    expect(patch).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/admin/vouchers/v3', { status: 'active' }))
  })

  it('tạo voucher: gửi mã in hoa và thời gian hiệu lực theo giờ Việt Nam', async () => {
    post.mockImplementation(() => Promise.resolve({ data: { success: true, data: voucher({ code: 'HE2027' }) } }))
    const user = renderPage()

    await screen.findByText('GIAM20')
    await user.click(screen.getByRole('button', { name: /Tạo voucher/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Mã voucher/), 'he2027')
    const from = within(dialog).getByPlaceholderText('Từ ngày')
    const to = within(dialog).getByPlaceholderText('Đến ngày')
    fireEvent.mouseDown(from)
    fireEvent.focus(from)
    fireEvent.change(from, { target: { value: '01/06/2027' } })
    fireEvent.keyDown(from, { key: 'Enter' })
    fireEvent.change(to, { target: { value: '30/06/2027' } })
    fireEvent.keyDown(to, { key: 'Enter' })
    await user.click(within(dialog).getByRole('button', { name: 'Tạo voucher' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/admin/vouchers',
        expect.objectContaining({
          code: 'HE2027',
          discountType: 'percentage',
          discountValue: 10,
          quantity: 10,
          validFrom: '2027-05-31T17:00:00.000Z',
          validTo: '2027-06-30T16:59:59.999Z',
        }),
      ),
    )
  }, 15_000)

  it('tạo voucher đã hết hạn (HETHAN10, 26/11 – 05/12/2020): báo lỗi ở ô thời gian, không gửi', async () => {
    const user = renderPage()

    await screen.findByText('GIAM20')
    await user.click(screen.getByRole('button', { name: /Tạo voucher/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Mã voucher/), 'hethan10')
    const from = within(dialog).getByPlaceholderText('Từ ngày')
    const to = within(dialog).getByPlaceholderText('Đến ngày')
    fireEvent.mouseDown(from)
    fireEvent.focus(from)
    fireEvent.change(from, { target: { value: '26/11/2020' } })
    fireEvent.keyDown(from, { key: 'Enter' })
    fireEvent.change(to, { target: { value: '05/12/2020' } })
    fireEvent.keyDown(to, { key: 'Enter' })
    await user.click(within(dialog).getByRole('button', { name: 'Tạo voucher' }))

    expect(await within(dialog).findByText(/Ngày kết thúc đã qua nên voucher sẽ không dùng được/)).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  }, 15_000)
  it('mức giảm 150%: báo lỗi 1–100%, không tự sửa thành 100 và không gửi', async () => {
    const user = renderPage()

    await screen.findByText('GIAM20')
    await user.click(screen.getByRole('button', { name: /Tạo voucher/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Mã voucher/), 'giam150')
    const percent = within(dialog).getByLabelText(/Mức giảm \(%\)/)
    await user.clear(percent)
    await user.type(percent, '150')
    await user.tab()
    expect(percent).toHaveValue('150')
    await user.click(within(dialog).getByRole('button', { name: 'Tạo voucher' }))

    expect(await within(dialog).findByText('Mức giảm theo phần trăm phải từ 1% đến 100%.')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  }, 15_000)

})
