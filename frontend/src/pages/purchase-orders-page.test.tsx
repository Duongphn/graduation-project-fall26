import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../contexts/theme-provider'
import { purchaseApi, type PurchaseOrder } from '../features/purchases/purchase-api'
import { PurchaseOrdersPage } from './purchase-orders-page'

const order: PurchaseOrder = {
  id: 'o1',
  code: 'PO261121-AB12C',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  toyId: 't1',
  itemDetails: { title: 'LEGO Duplo xe lửa số học' },
  deliveryMethod: 'DELIVERY',
  pricing: { itemPrice: 350_000, shippingFee: 30_000, platformFee: 17_500, totalPayable: 380_000, sellerNet: 362_500 },
  status: 'PAID',
  createdAt: '2026-11-21T03:00:00.000Z',
}

const renderAs = (role: 'buyer' | 'seller', url = '/purchases') =>
  render(
    // AccountLayout có nút đổi giao diện (cần ThemeProvider như ở main.tsx)
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}>
          <PurchaseOrdersPage role={role} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  )

const page = (items: PurchaseOrder[]) => ({
  items,
  pagination: { page: 1, limit: 10, totalItems: items.length, totalPages: 1, hasNextPage: false, hasPrevPage: false },
})

describe('PurchaseOrdersPage', () => {
  afterEach(() => vi.restoreAllMocks())

  it('lists sales with what the seller receives and the next step', async () => {
    const list = vi.spyOn(purchaseApi, 'list').mockResolvedValue(page([order]))
    renderAs('seller')

    expect(await screen.findByText('LEGO Duplo xe lửa số học')).toBeInTheDocument()
    expect(list).toHaveBeenCalledWith('seller', 1, 10, undefined)
    expect(screen.getByText('→ Cần gửi hàng')).toBeInTheDocument()
    expect(screen.getByText(/362\.500/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Đơn bán' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('link', { name: /LEGO Duplo/ })).toHaveAttribute('href', '/purchases/o1')
  })

  it('shows what the buyer paid and an empty state', async () => {
    vi.spyOn(purchaseApi, 'list').mockResolvedValueOnce(page([order]))
    renderAs('buyer')
    expect(await screen.findByText(/380\.000/)).toBeInTheDocument()
    expect(screen.queryByText('→ Cần gửi hàng')).not.toBeInTheDocument()
  })

  it.each(['buyer', 'seller'] as const)('DEF-ST-37: %s filters by status and goes back to page 1', async (role) => {
    const list = vi.spyOn(purchaseApi, 'list').mockResolvedValue(page([]))
    renderAs(role, '/purchases?status=paid&page=2')
    expect(await screen.findByText('Không có đơn nào ở trạng thái “Đã thanh toán”.')).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(role, 2, 10, 'PAID')
    expect(screen.getByRole('button', { name: 'Đã thanh toán' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByRole('button', { name: 'Đã huỷ' }))
    expect(await screen.findByText('Không có đơn nào ở trạng thái “Đã huỷ”.')).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(role, 1, 10, 'CANCELLED')

    await userEvent.click(screen.getByRole('button', { name: 'Xem tất cả đơn' }))
    expect(list).toHaveBeenLastCalledWith(role, 1, 10, undefined)
  })

  it('ignores an unknown status in the URL', async () => {
    const list = vi.spyOn(purchaseApi, 'list').mockResolvedValue(page([order]))
    renderAs('buyer', '/purchases?status=abc')
    expect(await screen.findByText('LEGO Duplo xe lửa số học')).toBeInTheDocument()
    expect(list).toHaveBeenCalledWith('buyer', 1, 10, undefined)
  })

  it('invites a buyer with no order to browse toys for sale', async () => {
    vi.spyOn(purchaseApi, 'list').mockResolvedValue(page([]))
    renderAs('buyer')
    expect(await screen.findByText('Bạn chưa mua món nào.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Tìm đồ chơi đang bán' })).toHaveAttribute('href', '/toys?type=sell')
  })
})
