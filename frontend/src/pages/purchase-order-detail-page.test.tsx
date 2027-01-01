import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../contexts/theme-provider'
import { chatApi } from '../features/chat/chat-api'
import { purchaseApi, type PurchaseOrder } from '../features/purchases/purchase-api'
import { PurchaseOrderDetailPage } from './purchase-order-detail-page'

const uploadImage = vi.fn()
vi.mock('../services/upload', () => ({
  uploadImage: (...args: unknown[]) => uploadImage(...args),
  UploadTooLargeError: class extends Error {},
}))

const order = (overrides: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: 'o1',
  code: 'PO261121-AB12C',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  toyId: 't1',
  itemDetails: { title: 'LEGO Duplo xe lửa số học', condition: 'Như mới (90–99%)' },
  deliveryMethod: 'DELIVERY',
  deliveryInfo: { recipientName: 'Vương Giang Trường', recipientPhone: '0901234567', province: 'Hà Nội', ward: 'Phường Cầu Giấy', street: '1 Trần Thái Tông' },
  pricing: { itemPrice: 350_000, shippingFee: 30_000, platformFee: 17_500, totalPayable: 380_000, sellerNet: 362_500 },
  status: 'PAID',
  paidAt: '2026-11-21T03:00:00.000Z',
  timer: { dueAt: '2026-11-23T03:00:00.000Z' },
  createdAt: '2026-11-21T03:00:00.000Z',
  ...overrides,
})

const renderAs = (userId: string, data: PurchaseOrder, { tokenOnly = false } = {}) => {
  if (tokenOnly) {
    // Phiên chỉ có token (đăng nhập trước bản sửa DEF-ST-82): id lấy từ claim userId của access token
    localStorage.setItem('toyflow-access-token', `h.${btoa(JSON.stringify({ userId, role: 'USER' }))}.s`)
  } else {
    localStorage.setItem('toyflow-user', JSON.stringify({ id: userId, fullName: 'X' }))
  }
  vi.spyOn(purchaseApi, 'detail').mockResolvedValue(data)
  render(
    // AccountLayout có nút đổi giao diện (cần ThemeProvider như ở main.tsx)
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {/* antd App: hộp xác nhận (modal.confirm) như ở App.tsx */}
        <App>
          <MemoryRouter initialEntries={['/purchases/o1']}>
            <Routes>
              <Route path="/purchases/:orderId" element={<PurchaseOrderDetailPage />} />
            </Routes>
          </MemoryRouter>
        </App>
      </QueryClientProvider>
    </ThemeProvider>,
  )
}

describe('PurchaseOrderDetailPage', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    uploadImage.mockReset()
    localStorage.clear()
  })

  it('DEF-ST-82: seller whose session only has the access token still sees the ship form', async () => {
    renderAs('seller-1', order(), { tokenOnly: true })

    expect(await screen.findByRole('heading', { name: /Đơn bán PO261121-AB12C/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Xác nhận đã gửi hàng' })).toBeInTheDocument()
  })

  it('seller of a paid order: uploads the packing photo and ships with the tracking code', async () => {
    uploadImage.mockResolvedValue({ url: 'https://res.cloudinary.com/x/pack.jpg', publicId: 'toyflow/toys/pack' })
    const shipped = order({
      status: 'SHIPPING',
      shippedAt: '2026-11-21T05:00:00.000Z',
      shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123' },
    })
    const ship = vi.spyOn(purchaseApi, 'ship').mockResolvedValue(shipped)
    renderAs('seller-1', order())

    expect(await screen.findByRole('heading', { name: /Đơn bán PO261121-AB12C/ })).toBeInTheDocument()
    expect(screen.getByText('Bạn sẽ nhận').nextElementSibling).toHaveTextContent('362.500')
    // Người bán tự gửi hàng nên nhận lại phí giao
    expect(screen.getByText('Phí giao hàng').nextElementSibling).toHaveTextContent('+30.000')

    // Missing tracking code and photo
    await userEvent.selectOptions(screen.getByLabelText('Đơn vị vận chuyển'), 'Viettel Post')
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận đã gửi hàng' }))
    expect(screen.getByText('Vui lòng nhập mã vận đơn.')).toBeInTheDocument()
    expect(screen.getByText(/Thêm ít nhất 1 ảnh/)).toBeInTheDocument()
    expect(ship).not.toHaveBeenCalled()

    // The page reloads the order after shipping: the server now returns it as SHIPPING
    vi.mocked(purchaseApi.detail).mockResolvedValue(shipped)
    await userEvent.type(screen.getByLabelText(/Mã vận đơn/), 'VTP123')
    await userEvent.upload(screen.getByLabelText('Chọn ảnh đóng gói'), new File(['x'], 'pack.jpg', { type: 'image/jpeg' }))
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận đã gửi hàng' }))
    // Hộp xác nhận hiện trước; chưa gửi gì cho tới khi bấm "Xác nhận"
    expect(await screen.findAllByText('Xác nhận đã gửi hàng?')).not.toHaveLength(0)
    expect(ship).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))

    expect(uploadImage).toHaveBeenCalledWith(expect.any(File), 'TOY_PHOTO')
    expect(ship).toHaveBeenCalledWith('o1', {
      carrierName: 'Viettel Post',
      trackingCode: 'VTP123',
      photos: [{ url: 'https://res.cloudinary.com/x/pack.jpg', publicId: 'toyflow/toys/pack' }],
      note: undefined,
    })
    expect(await screen.findByText(/Đã gửi hàng. Tiền về ví khi người mua xác nhận/)).toBeInTheDocument()
  })

  it('người mua huỷ đơn đã thanh toán: nhập lý do rồi gửi', async () => {
    const reason = 'Gia đình đổi kế hoạch, không cần nữa.'
    const cancelled = order({ status: 'CANCELLED', cancelledAt: '2026-11-21T04:00:00.000Z', cancellation: { by: 'BUYER', reason } })
    const cancel = vi.spyOn(purchaseApi, 'cancel').mockResolvedValue(cancelled)
    renderAs('buyer-1', order())

    await userEvent.click(await screen.findByRole('button', { name: 'Huỷ đơn' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Hoàn 380\.000\s₫ về ví người mua/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Tin được mở bán lại/)).toBeInTheDocument()

    vi.mocked(purchaseApi.detail).mockResolvedValue(cancelled)
    expect(within(dialog).getByText(/Lý do huỷ \(người bán sẽ thấy\)/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByRole('textbox'), reason)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Huỷ đơn' }))

    await waitFor(() => expect(cancel).toHaveBeenCalledWith('o1', reason))
    expect(await screen.findByText(/Bạn đã huỷ đơn\. Lý do: Gia đình đổi kế hoạch/)).toBeInTheDocument()
  })

  it('người bán cũng huỷ được đơn đã thanh toán, tin vẫn ẩn', async () => {
    renderAs('seller-1', order())

    await userEvent.click(await screen.findByRole('button', { name: 'Huỷ đơn' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Lý do huỷ \(người mua sẽ thấy\)/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Tin của bạn sẽ ở trạng thái ẩn/)).toBeInTheDocument()
  })

  it('không có nút Huỷ đơn khi đơn đã gửi hàng', async () => {
    renderAs('buyer-1', order({ status: 'SHIPPING', shippedAt: '2026-11-21T05:00:00.000Z', shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123' } }))

    expect(await screen.findByText('VTP123')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Huỷ đơn' })).not.toBeInTheDocument()
  })

  it('đơn do người bán huỷ: người mua thấy ai huỷ và lý do', async () => {
    renderAs('buyer-1', order({ status: 'CANCELLED', cancelledAt: '2026-11-21T04:00:00.000Z', cancellation: { by: 'SELLER', reason: 'Đồ chơi bị hỏng' } }))

    // Lý do chưa có dấu chấm cuối thì trang tự thêm
    expect(await screen.findByText(/Người bán đã huỷ đơn\. Lý do: Đồ chơi bị hỏng\. ToyFlow/)).toBeInTheDocument()
    expect(screen.getByText(/ToyFlow đã hoàn toàn bộ tiền vào ví của bạn/)).toBeInTheDocument()
  })

  it.each([
    ['buyer-1', /ToyFlow đã hoàn toàn bộ tiền vào ví của bạn/],
    ['seller-1', /Tin của bạn đang ẩn/],
  ])('Admin hoàn tiền theo báo cáo: %s thấy lý do và tiền về đâu', async (userId, money) => {
    renderAs(userId, order({ status: 'CANCELLED', cancelledAt: '2026-11-23T03:00:00.000Z', cancellation: { by: 'ADMIN', reason: 'Gửi nhầm món' }, history: [{ status: 'CANCELLED', at: '2026-11-23T03:00:00.000Z', by: 'ADMIN' }] }))

    const text = await screen.findByText(/Quản trị viên đã huỷ đơn\. Lý do: Gửi nhầm món\./)
    expect(text).toHaveTextContent(money)
    expect(screen.queryByText('Bạn sẽ nhận')).not.toBeInTheDocument()
    expect(screen.queryByText(/tự huỷ/)).not.toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Lịch sử trạng thái' })).getByRole('listitem')).toHaveTextContent('Quản trị viên')
  })

  it('đơn tự huỷ vì quá hạn vẫn hiện câu cũ', async () => {
    renderAs('seller-1', order({ status: 'CANCELLED', cancelledAt: '2026-11-23T03:00:00.000Z', cancellation: { by: 'SYSTEM', reason: 'Người bán không gửi hàng đúng hạn' } }))

    expect(await screen.findByText(/Đơn đã tự huỷ vì quá 48 giờ chưa gửi hàng/)).toBeInTheDocument()
  })

  it('buyer of a paid order only waits for the seller', async () => {
    renderAs('buyer-1', order())

    expect(await screen.findByText(/Đang chờ người bán gửi hàng \(hạn/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xác nhận đã gửi hàng' })).not.toBeInTheDocument()
    expect(screen.getByText('Đã thanh toán (ký quỹ)')).toBeInTheDocument()
  })

  it('buyer of a shipped order: needs a receipt photo to mark it delivered, then can confirm (GB-20)', async () => {
    uploadImage.mockResolvedValue({ url: 'https://res.cloudinary.com/x/receipt.jpg', publicId: 'toyflow/toys/buyer-1/receipt' })
    const shipped = order({ status: 'SHIPPING', shippedAt: '2026-11-21T05:00:00.000Z' })
    const delivered = order({
      status: 'DELIVERED',
      deliveredAt: '2026-11-22T02:00:00.000Z',
      receiptPhotos: [{ url: 'https://res.cloudinary.com/x/receipt.jpg', publicId: 'toyflow/toys/buyer-1/receipt' }],
    })
    const deliver = vi.spyOn(purchaseApi, 'deliver').mockResolvedValue(delivered)
    renderAs('buyer-1', shipped)

    const button = await screen.findByRole('button', { name: 'Xác nhận đã giao hàng' })
    expect(screen.queryByRole('button', { name: 'Đã nhận & hài lòng' })).not.toBeInTheDocument()
    await userEvent.click(button)
    expect(screen.getByText('Thêm ít nhất 1 ảnh nhận hàng.')).toBeInTheDocument()

    await userEvent.upload(screen.getByLabelText(/Ảnh nhận hàng/), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))
    await userEvent.click(button)
    vi.mocked(purchaseApi.detail).mockResolvedValue(delivered)
    await userEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }))

    await waitFor(() =>
      expect(deliver).toHaveBeenCalledWith('o1', {
        photos: [{ url: 'https://res.cloudinary.com/x/receipt.jpg', publicId: 'toyflow/toys/buyer-1/receipt' }],
      }),
    )
    expect(await screen.findByRole('button', { name: 'Đã nhận & hài lòng' })).toBeDisabled()
    expect(screen.getByRole('img', { name: 'Ảnh nhận hàng 1' })).toBeInTheDocument()
  })

  it('DEF-ST-37: shows who made each status change', async () => {
    renderAs(
      'buyer-1',
      order({
        status: 'COMPLETED',
        buyerName: 'Vương Giang Trường',
        sellerName: 'Lê Vũ Cường',
        history: [
          { status: 'PAID', at: '2026-11-21T03:00:00.000Z', by: 'BUYER', userId: 'buyer-1' },
          { status: 'SHIPPING', at: '2026-11-21T05:00:00.000Z', by: 'SELLER', userId: 'seller-1' },
          { status: 'COMPLETED', at: '2026-11-28T05:00:00.000Z', by: 'SYSTEM' },
        ],
      }),
    )
    const rows = within(await screen.findByRole('list', { name: 'Lịch sử trạng thái' })).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent(/Đã thanh toán.*Người mua · Vương Giang Trường/)
    expect(rows[1]).toHaveTextContent(/Đang giao.*Người bán · Lê Vũ Cường/)
    expect(rows[2]).toHaveTextContent(/Hoàn tất.*Hệ thống/)
  })

  it.each([
    ['buyer-1', 'Nhắn tin với người bán'],
    ['seller-1', 'Nhắn tin với người mua'],
  ])('DEF-UT-15: %s opens the chat of the order', async (userId, label) => {
    localStorage.setItem('toyflow-access-token', `h.${btoa(JSON.stringify({ userId, role: 'USER' }))}.s`)
    const open = vi.spyOn(chatApi, 'open').mockReturnValue(new Promise(() => {}))
    renderAs(userId, order())
    await userEvent.click(await screen.findByRole('button', { name: label }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('PURCHASE_ORDER', 'o1'))
  })

  it('buyer of a delivered order: confirms receipt after ticking the check', async () => {
    const completed = order({ status: 'COMPLETED', completedAt: '2026-11-22T03:00:00.000Z' })
    const receive = vi.spyOn(purchaseApi, 'receive').mockResolvedValue(completed)
    renderAs(
      'buyer-1',
      order({
        status: 'DELIVERED',
        shippedAt: '2026-11-21T05:00:00.000Z',
        shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123', photos: [{ url: 'https://res.cloudinary.com/x/pack.jpg' }] },
      }),
    )

    expect(await screen.findByText('VTP123')).toBeInTheDocument()
    expect(screen.getByText(/đơn tự hoàn tất lúc/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Ảnh đóng gói 1' })).toBeInTheDocument()
    const confirmButton = screen.getByRole('button', { name: 'Đã nhận & hài lòng' })
    expect(confirmButton).toBeDisabled()

    vi.mocked(purchaseApi.detail).mockResolvedValue(completed)
    await userEvent.click(screen.getByLabelText(/Tôi đã nhận và kiểm tra/))
    await userEvent.click(confirmButton)
    // DEF-ST-123: hộp thoại nêu tổng đơn (350.000 + phí giao 30.000), không phải giá món
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Chuyển 380\.000\s₫ đang giữ ký quỹ cho người bán/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Chuyển 350\.000/)).not.toBeInTheDocument()
    const amounts = within(dialog).getByLabelText('Số tiền của đơn')
    expect(amounts).toHaveTextContent(/Giá món350\.000\s₫/)
    expect(amounts).toHaveTextContent(/Phí giao hàng30\.000\s₫/)
    expect(amounts).toHaveTextContent(/Tổng đơn đã thanh toán380\.000\s₫/)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }))

    expect(receive).toHaveBeenCalledWith('o1')
    expect(await screen.findByText(/Đơn đã hoàn tất. Cảm ơn bạn/)).toBeInTheDocument()
  })

  it('DEF-ST-123: pick-up order (no delivery fee): the dialog shows the total paid and "Miễn phí"', async () => {
    renderAs(
      'buyer-1',
      order({
        status: 'DELIVERED',
        deliveryMethod: 'LOCAL_PICKUP',
        pricing: { itemPrice: 300_000, shippingFee: 0, platformFee: 15_000, totalPayable: 300_000, sellerNet: 285_000 },
        shippedAt: '2026-11-21T05:00:00.000Z',
        shippingInfo: { carrierName: 'Tự giao', trackingCode: '' },
      }),
    )
    await userEvent.click(await screen.findByLabelText(/Tôi đã nhận và kiểm tra/))
    await userEvent.click(screen.getByRole('button', { name: 'Đã nhận & hài lòng' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Chuyển 300\.000\s₫ đang giữ ký quỹ cho người bán/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Số tiền của đơn')).toHaveTextContent(/Phí giao hàngMiễn phí/)
  })

  it('buyer of an order the seller did not ship in time sees the refund', async () => {
    renderAs('buyer-1', order({ status: 'CANCELLED', cancelledAt: '2026-11-23T03:05:00.000Z', timer: undefined }))

    expect(await screen.findByText(/ToyFlow đã hoàn toàn bộ tiền vào ví của bạn/)).toBeInTheDocument()
    expect(screen.getByText('Đã huỷ')).toBeInTheDocument()
    expect(screen.getByText(/Huỷ lúc/)).toBeInTheDocument()
    expect(screen.getByText('Đã hoàn vào ví').nextElementSibling).toHaveTextContent('380.000')
    expect(screen.getByRole('link', { name: 'Xem ví' })).toHaveAttribute('href', '/wallet')
    expect(screen.queryByRole('button', { name: 'Đã nhận & hài lòng' })).not.toBeInTheDocument()
  })

  it('seller of a completed order sees what reached the wallet', async () => {
    renderAs(
      'seller-1',
      order({
        status: 'COMPLETED',
        settlement: { settledAt: '2026-11-22T03:00:00.000Z', sellerReceived: 362_500, platformFee: 17_500 },
      }),
    )

    expect(await screen.findByText('Đã nhận vào ví')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Xem ví' })).toHaveAttribute('href', '/wallet')
    // Order created before UC30 (no rate kept): the rate comes from the amounts
    expect(screen.getByText('Hoa hồng ToyFlow (5%)')).toBeInTheDocument()
  })

  // UC30, GB-38: the order shows the commission and the time limits it was created with
  it('shows the commission rate and time limits kept on the order', async () => {
    renderAs(
      'seller-1',
      order({
        status: 'CANCELLED',
        cancelledAt: '2026-11-22T03:05:00.000Z',
        timer: undefined,
        pricing: { itemPrice: 350_000, shippingFee: 20_000, platformFee: 35_000, platformFeeRate: 0.1, totalPayable: 370_000, sellerNet: 335_000 },
        policy: { shipDeadlineHours: 24, autoCompleteDays: 3 },
      }),
    )

    expect(await screen.findByText('Hoa hồng ToyFlow (10%)')).toBeInTheDocument()
    expect(screen.getByText(/quá 24 giờ chưa gửi hàng/)).toBeInTheDocument()
  })

  it('người bán của đơn đang giữ tiền thấy lý do Admin ghi', async () => {
    const held = order({
      status: 'SHIPPING',
      shippedAt: '2026-11-21T05:00:00.000Z',
      shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123' },
      payoutHold: { heldAt: '2026-11-22T03:00:00.000Z', note: 'Hàng không đúng mô tả' },
    })
    renderAs('seller-1', held)
    // Lý do chưa có dấu chấm thì trang thêm một dấu; bỏ giữ không trả tiền ngay
    expect(
      await screen.findByText(
        /ToyFlow đang tạm giữ tiền trong lúc Admin xem xét\. Lý do: Hàng không đúng mô tả\. Tiền về ví ngay khi người mua xác nhận đã nhận hàng\. Nếu người mua không xác nhận, đơn chỉ tự hoàn tất sau khi Admin bỏ giữ \(sớm nhất lúc/,
      ),
    ).toBeInTheDocument()
  })

  it('lý do đã có dấu chấm thì không thêm dấu chấm thứ hai', async () => {
    renderAs('seller-1', order({
      status: 'SHIPPING',
      shippedAt: '2026-11-21T05:00:00.000Z',
      shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123' },
      payoutHold: { heldAt: '2026-11-22T03:00:00.000Z', note: 'Đang xem xét báo cáo hàng không đúng mô tả.' },
    }))
    expect(await screen.findByText(/Lý do: Đang xem xét báo cáo hàng không đúng mô tả\. Tiền về ví ngay/)).toBeInTheDocument()
    expect(screen.queryByText(/mô tả\.\./)).not.toBeInTheDocument()
  })

  it('người mua của đơn đang giữ tiền thấy thông báo', async () => {
    renderAs('buyer-1', order({
      status: 'SHIPPING',
      shippedAt: '2026-11-21T05:00:00.000Z',
      shippingInfo: { carrierName: 'Viettel Post', trackingCode: 'VTP123' },
      payoutHold: { heldAt: '2026-11-22T03:00:00.000Z', note: 'Hàng không đúng mô tả' },
    }))
    expect(await screen.findByText(/Admin đang tạm giữ tiền của đơn trong lúc xem xét báo cáo của bạn/)).toBeInTheDocument()
  })
})
