import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { violationReportsApi } from '../api'
import type { ReportDetail } from '../types'
import { ViolationReportDetailPage } from './ViolationReportDetailPage'

// No network: the api module is replaced; each test decides what the server answers.
vi.mock('../api', () => ({ violationReportsApi: { detail: vi.fn(), resolve: vi.fn(), payoutHold: vi.fn(), refundPurchase: vi.fn() } }))

const detail = vi.mocked(violationReportsApi.detail)
const payoutHold = vi.mocked(violationReportsApi.payoutHold)

const REPORTER = '64b000000000000000000030'
const REPORTED = '64b000000000000000000040'
const REPORTED_MESSAGE = '64b000000000000000000002'

const base: ReportDetail = {
  id: '64b000000000000000000010',
  status: 'pending',
  reason: 'contact_outside',
  isUnsafe: false,
  unsafeIssues: [],
  description: 'Đòi liên hệ ngoài ToyFlow.',
  target: { kind: 'user', id: REPORTED, label: 'Chủ đồ chơi' },
  reporter: { id: REPORTER, fullName: 'Người báo cáo', maskedPhone: '+8490***0001' },
  reportedUser: {
    id: REPORTED,
    fullName: 'Chủ đồ chơi',
    maskedPhone: '+8490***0002',
    role: 'USER',
    accountStatus: 'ACTIVE',
    lockedUntil: null,
    violationCount: 0,
    pendingReportCount: 1,
  },
  toy: null,
  message: null,
  conversation: null,
  evidence: [],
  evidenceCount: 0,
  resolution: null,
  otherPendingReports: 0,
  purchaseOrders: [],
  createdAt: '2026-12-16T08:05:00.000Z',
}

const conversation: NonNullable<ReportDetail['conversation']> = {
  id: '64b0000000000000000000c1',
  participants: [
    { id: REPORTER, fullName: 'Người báo cáo' },
    { id: REPORTED, fullName: 'Chủ đồ chơi' },
  ],
  messages: [
    {
      id: '64b0000000000000000000a1',
      senderId: REPORTER,
      senderName: 'Người báo cáo',
      text: 'Chào bạn, xe còn không?',
      images: [],
      masked: false,
      isReported: false,
      createdAt: '2026-12-16T08:00:00.000Z',
    },
    {
      id: REPORTED_MESSAGE,
      senderId: REPORTED,
      senderName: 'Chủ đồ chơi',
      text: 'Gọi mình qua số *** nhé',
      images: [{ url: 'https://example.com/chat.jpg' }],
      masked: true,
      isReported: false,
      createdAt: '2026-12-16T08:01:00.000Z',
    },
  ],
  hasEarlier: false,
  hasLater: false,
}

const renderPage = () => {
  const router = createMemoryRouter(
    [{ path: '/admin/violation-reports/:id', element: <ViolationReportDetailPage /> }],
    { initialEntries: [`/admin/violation-reports/${base.id}`] },
  )
  renderWithProviders(<RouterProvider router={router} />)
}

beforeEach(() => {
  detail.mockReset()
  payoutHold.mockReset()
})

describe('ViolationReportDetailPage (UC29, STC_COM_05)', () => {
  it('hiển thị cuộc trò chuyện của báo cáo người dùng gửi từ phòng chat, chỉ đọc và đã che', async () => {
    detail.mockResolvedValue({ ...base, conversation })
    renderPage()

    const list = await screen.findByRole('list', { name: 'Tin nhắn trong cuộc trò chuyện' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Chào bạn, xe còn không?')
    expect(items[1]).toHaveTextContent('Gọi mình qua số *** nhé')
    expect(items[1]).toHaveTextContent('Người bị báo cáo')
    expect(within(items[1]).getByText('Thông tin liên hệ trong tin nhắn đã được che.')).toBeInTheDocument()
    expect(within(items[1]).getByRole('img', { name: 'Ảnh 1 trong tin nhắn' })).toBeInTheDocument()
    expect(screen.getByText('Cuộc trò chuyện (2 tin nhắn)')).toBeInTheDocument()
    // Read-only: no message box or send button.
    expect(within(list).queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gửi/ })).not.toBeInTheDocument()
  })

  it('đánh dấu tin nhắn bị báo cáo và có liên kết tới cuộc trò chuyện', async () => {
    detail.mockResolvedValue({
      ...base,
      target: { kind: 'message', id: REPORTED_MESSAGE, label: 'Gọi mình qua số *** nhé' },
      message: {
        id: REPORTED_MESSAGE,
        content: 'Gọi mình qua số *** nhé',
        sentAt: '2026-12-16T08:01:00.000Z',
        conversationId: conversation.id,
      },
      conversation: {
        ...conversation,
        messages: conversation.messages.map((m) => ({ ...m, isReported: m.id === REPORTED_MESSAGE })),
      },
    })
    renderPage()

    const list = await screen.findByRole('list', { name: 'Tin nhắn trong cuộc trò chuyện' })
    const highlighted = within(list).getByText('Tin nhắn bị báo cáo').closest('li')
    expect(highlighted).toHaveAttribute('aria-current', 'true')
    expect(highlighted).toHaveTextContent('Gọi mình qua số *** nhé')
    expect(screen.getByRole('link', { name: 'Xem trong cuộc trò chuyện' })).toHaveAttribute(
      'href',
      '#report-conversation',
    )
  })

  it('báo cáo cũ không có cuộc trò chuyện vẫn hiển thị bình thường', async () => {
    detail.mockResolvedValue(base)
    renderPage()

    expect(await screen.findByText('Đòi liên hệ ngoài ToyFlow.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Tin nhắn trong cuộc trò chuyện' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Cuộc trò chuyện \(/)).not.toBeInTheDocument()
  })

  // Evaluation III.C: the buyer reported the seller; the Admin holds the payout of their sent purchase.
  const order = {
    id: '64b0000000000000000000d1',
    code: 'PO261219-ABCDE',
    status: 'SHIPPING' as const,
    totalPayable: 230_000,
    autoCompleteAt: '2026-12-26T08:00:00.000Z',
    payoutHold: null,
  }

  it('tạm giữ tiền đơn mua với người bị báo cáo sau khi nhập lý do', async () => {
    const user = userEvent.setup()
    detail.mockResolvedValue({ ...base, purchaseOrders: [order] })
    payoutHold.mockResolvedValue({ ...order, payoutHold: { heldAt: '2026-12-19T08:00:00.000Z', note: 'Hàng không đúng mô tả, đang xem xét.', reportId: base.id } })
    renderPage()

    expect(await screen.findByText('PO261219-ABCDE')).toBeInTheDocument()
    expect(screen.getByText(/Tự trả tiền cho người bán lúc/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tạm giữ tiền' }))
    const dialog = await screen.findByRole('dialog')
    const ok = within(dialog).getByRole('button', { name: 'Tạm giữ tiền' })
    expect(ok).toBeDisabled()
    await user.type(within(dialog).getByRole('textbox', { name: 'Lý do gửi người mua và người bán' }), ' Hàng không đúng mô tả, đang xem xét. ')
    expect(ok).toBeEnabled()
    await user.click(ok)

    await waitFor(() =>
      expect(payoutHold).toHaveBeenCalledWith(base.id, { orderId: order.id, hold: true, note: 'Hàng không đúng mô tả, đang xem xét.' }),
    )
    expect(await screen.findByText('Đã tạm giữ tiền của đơn.')).toBeInTheDocument()
  }, 15_000)

  it('hoàn tiền người mua: chỉ có ở đơn đang giữ, phải nhập lý do', async () => {
    const user = userEvent.setup()
    const refundPurchase = vi.mocked(violationReportsApi.refundPurchase)
    refundPurchase.mockResolvedValue({ id: order.id, code: order.code, refund: 230_000 })
    const free = { ...order, id: '64b0000000000000000000d2', code: 'PO261219-FREE1' }
    const held = { ...order, payoutHold: { heldAt: '2026-12-19T08:00:00.000Z', note: 'Đang xem xét.', reportId: base.id } }
    detail.mockResolvedValue({ ...base, purchaseOrders: [free, held] })
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Hoàn tiền người mua' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/230\.000.*người bán không nhận tiền/)
    const ok = within(dialog).getByRole('button', { name: 'Hoàn tiền' })
    expect(ok).toBeDisabled()
    await user.type(within(dialog).getByRole('textbox'), ' Gửi nhầm món. ')
    await user.click(ok)
    await waitFor(() => expect(refundPurchase).toHaveBeenCalledWith(base.id, { orderId: order.id, note: 'Gửi nhầm món.' }))
    expect(await screen.findByText(/Đã hoàn 230\.000.*PO261219-ABCDE/)).toBeInTheDocument()
  }, 15_000)

  it('đơn đang giữ hiển thị lý do và nút bỏ giữ, kể cả khi báo cáo đã đóng', async () => {
    detail.mockResolvedValue({
      ...base,
      status: 'resolved',
      purchaseOrders: [{ ...order, payoutHold: { heldAt: '2026-12-19T08:00:00.000Z', note: 'Đang xem xét.', reportId: base.id } }],
    })
    renderPage()

    expect(await screen.findByText(/Đang tạm giữ từ/)).toBeInTheDocument()
    expect(screen.getByText('Lý do: Đang xem xét.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bỏ giữ' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tạm giữ tiền' })).not.toBeInTheDocument()
  })
})
