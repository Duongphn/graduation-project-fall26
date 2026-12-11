import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { PurchaseOrder } from '../../purchases/purchase-api'
import type { OrderReviews, Review } from '../reviews-api'
import type { RentalOrderDetail } from '../../rentals/rental-orders-api'
import { PurchaseReviewPanel } from './purchase-review-panel'
import { RentalReviewPanel } from './rental-review-panel'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)
const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })

const NOW = Date.parse('2026-11-02T03:00:00Z')
const order = { id: 'p1', code: 'PO-1', toyId: 't1', status: 'COMPLETED' } as unknown as PurchaseOrder

const review: Review = {
  id: 'rv1',
  direction: 'BUYER_TO_SELLER',
  reviewer: { id: 'b1', fullName: 'Nguyễn Văn Mua' },
  userRating: 5,
  toyRating: 4,
  comment: 'Đóng gói cẩn thận',
  createdAt: '2026-11-02T02:00:00.000Z',
}

let reviews: OrderReviews

const mockServer = () =>
  get.mockImplementation((url: string) => {
    if (url === '/purchase-orders/p1/reviews' || url === '/rentals/r1/reviews') return ok(reviews) as never
    if (url === '/settings/public') {
      return ok({ withdrawal: { minAmount: 50_000, maxAmount: 20_000_000 }, reviewWindowDays: 14 }) as never
    }
    return Promise.reject(new Error(`unexpected GET ${url}`)) as never
  })

const pickStars = async (user: ReturnType<typeof userEvent.setup>, group: number, stars: number) => {
  const groups = screen.getAllByRole('radiogroup')
  await user.click(within(groups[group]).getByRole('radio', { name: new RegExp(`^${stars} sao`) }))
}

describe('PurchaseReviewPanel (UC24, đơn mua)', () => {
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
    reviews = { myReview: null, theirReview: null, canReview: true, reviewDeadline: '2026-11-15T03:00:00.000Z' }
    mockServer()
  })

  it('người mua chấm người bán và món đồ rồi gửi một lần', async () => {
    post.mockImplementation(() => ok(review) as never)
    const user = userEvent.setup()
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer now={NOW} />)

    expect(await screen.findByText('Bạn thấy người bán và món đồ thế nào?')).toBeInTheDocument()
    expect(screen.getByText(/Người bán: mô tả trung thực/)).toBeInTheDocument()
    expect(screen.getByText(/Đồ chơi: tình trạng/)).toBeInTheDocument()

    await pickStars(user, 0, 5)
    await pickStars(user, 1, 4)
    await user.type(screen.getByRole('textbox'), 'Đóng gói cẩn thận')
    await user.click(screen.getByRole('button', { name: /Gửi đánh giá/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Gửi đánh giá' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/purchase-orders/p1/reviews',
        { userRating: 5, toyRating: 4, comment: 'Đóng gói cẩn thận' },
      ),
    )
  })

  it('bắt chấm cả món đồ trước khi gửi', async () => {
    const user = userEvent.setup()
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer now={NOW} />)
    await screen.findByText('Bạn thấy người bán và món đồ thế nào?')

    await pickStars(user, 0, 5)
    await user.click(screen.getByRole('button', { name: /Gửi đánh giá/ }))
    expect(await screen.findByText('Vui lòng chấm điểm đồ chơi.')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('chặn số điện thoại trong nhận xét', async () => {
    const user = userEvent.setup()
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer now={NOW} />)
    await screen.findByText('Bạn thấy người bán và món đồ thế nào?')

    await pickStars(user, 0, 5)
    await pickStars(user, 1, 5)
    await user.type(screen.getByRole('textbox'), 'Gọi 0912 345 678 nhé')
    expect(screen.getByText('Nhận xét không được chứa số điện thoại, email hoặc liên kết.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Gửi đánh giá/ }))
    expect(post).not.toHaveBeenCalled()
  })

  it('đã đánh giá: hiện đánh giá đã khoá, không còn form', async () => {
    reviews = { ...reviews, myReview: review, canReview: false }
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer now={NOW} />)

    expect(await screen.findByText('Bạn đã đánh giá')).toBeInTheDocument()
    expect(screen.getByText('Người bán')).toBeInTheDocument()
    expect(screen.getByText(/Đánh giá không chỉnh sửa được/)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('quá hạn: báo hết hạn theo số ngày cấu hình', async () => {
    reviews = { ...reviews, canReview: false }
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer now={NOW} />)

    expect(await screen.findByText('Đã hết hạn đánh giá')).toBeInTheDocument()
    expect(await screen.findByText(/có 14 ngày sau khi đơn hoàn tất/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gửi đánh giá/ })).not.toBeInTheDocument()
  })

  it('người bán chỉ xem đánh giá nhận được, không có form', async () => {
    reviews = { myReview: null, theirReview: review, canReview: false, reviewDeadline: reviews.reviewDeadline }
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer={false} now={NOW} />)

    expect(await screen.findByText('Đánh giá người mua dành cho bạn')).toBeInTheDocument()
    expect(screen.getByText('Nguyễn Văn Mua')).toBeInTheDocument()
    expect(screen.getByText('Đóng gói cẩn thận')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gửi đánh giá/ })).not.toBeInTheDocument()
  })

  it('người bán chưa được đánh giá', async () => {
    reviews = { ...reviews, canReview: false }
    renderWithProviders(<PurchaseReviewPanel order={order} isBuyer={false} now={NOW} />)
    expect(await screen.findByText(/Người mua chưa đánh giá/)).toBeInTheDocument()
  })
})

// Form dùng chung với đơn thuê: đơn thuê vẫn gửi tới /rentals, chủ đồ không chấm đồ chơi
describe('RentalReviewPanel sau khi tách form dùng chung', () => {
  const rental = { id: 'r1', toyId: 't1', status: 'COMPLETED' } as unknown as RentalOrderDetail

  beforeEach(() => {
    get.mockReset()
    post.mockReset()
    reviews = { myReview: null, theirReview: null, canReview: true, reviewDeadline: '2026-11-15T03:00:00.000Z' }
    mockServer()
  })

  it('chủ đồ chỉ chấm người thuê và gửi tới /rentals', async () => {
    post.mockImplementation(() => ok({ ...review, direction: 'OWNER_TO_RENTER' }) as never)
    const user = userEvent.setup()
    renderWithProviders(<RentalReviewPanel order={rental} isRenter={false} now={NOW} />)

    expect(await screen.findByText('Bạn thấy người thuê thế nào?')).toBeInTheDocument()
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1)
    await pickStars(user, 0, 4)
    await user.click(screen.getByRole('button', { name: /Gửi đánh giá/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Gửi đánh giá' }))
    await waitFor(() => expect(post).toHaveBeenCalledWith('/rentals/r1/reviews', { userRating: 4 }))
  })
})
