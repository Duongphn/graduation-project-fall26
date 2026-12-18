import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '../../../services/api-error'
import { renderWithProviders } from '../../../test/render'
import { violationReportsApi } from '../api'
import { ReportViolationModal } from './ReportViolationModal'
import type { ReportTarget } from './ReportViolationModal'

vi.mock('../api', () => ({ violationReportsApi: { create: vi.fn() } }))

const create = vi.mocked(violationReportsApi.create)

const toyTarget: ReportTarget = { kind: 'toy', id: '64b000000000000000000020', label: 'Xe gỗ' }
const userTarget: ReportTarget = { kind: 'user', id: '64b000000000000000000040', label: 'Chủ đồ chơi' }

const DESCRIPTION = 'Người bán yêu cầu chuyển khoản ngoài ToyFlow.'

const renderModal = (target: ReportTarget) => {
  const onClose = vi.fn()
  renderWithProviders(<ReportViolationModal open target={target} onClose={onClose} />)
  return { onClose, user: userEvent.setup() }
}

const send = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Gửi báo cáo' }))

// A valid form opens the confirmation dialog first: nothing is sent until "Xác nhận".
const sendAndConfirm = async (user: ReturnType<typeof userEvent.setup>) => {
  await send(user)
  expect(await screen.findAllByText('Xác nhận gửi báo cáo vi phạm?')).not.toHaveLength(0)
  expect(create).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Xác nhận' }))
}

beforeEach(() => {
  create.mockReset()
  create.mockResolvedValue({ id: 'r1', status: 'pending' })
})

describe('ReportViolationModal (UC28)', () => {
  it('requires a reason and a description of at least 10 characters', async () => {
    const { user } = renderModal(userTarget)

    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), 'ngắn')
    await send(user)

    expect(await screen.findByText('Vui lòng chọn lý do báo cáo.')).toBeInTheDocument()
    expect(screen.getByText('Mô tả cần ít nhất 10 ký tự.')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
  }, 15_000)

  it('reports a user without the unsafe toy reason, then closes', async () => {
    const { user, onClose } = renderModal(userTarget)
    expect(screen.queryByRole('radio', { name: 'Đồ chơi không an toàn' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Giao dịch ngoài ToyFlow' }))
    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), DESCRIPTION)
    await sendAndConfirm(user)

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({
      targetKind: 'user',
      targetId: userTarget.id,
      reason: 'contact_outside',
      description: DESCRIPTION,
    })
  }, 15_000)

  it('gửi kèm conversationId khi báo cáo từ phòng chat và hiện MSG42', async () => {
    const { user, onClose } = renderModal({ ...userTarget, conversationId: '64b0000000000000000000c1' })

    await user.click(screen.getByRole('radio', { name: 'Giao dịch ngoài ToyFlow' }))
    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), DESCRIPTION)
    await sendAndConfirm(user)

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith({
      targetKind: 'user',
      targetId: userTarget.id,
      conversationId: '64b0000000000000000000c1',
      reason: 'contact_outside',
      description: DESCRIPTION,
    })
    expect(await screen.findByText('Đã nhận được báo cáo của bạn.')).toBeInTheDocument()
  }, 15_000)

  it('asks for at least one issue with an unsafe toy and sends the issues', async () => {
    const { user } = renderModal(toyTarget)

    await user.click(screen.getByRole('radio', { name: 'Đồ chơi không an toàn' }))
    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), 'Bánh xe bị nứt, có cạnh sắc.')
    await send(user)
    expect(await screen.findByText('Vui lòng chọn ít nhất một vấn đề an toàn.')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox', { name: 'Bị vỡ hoặc có cạnh sắc' }))
    await sendAndConfirm(user)

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        targetKind: 'toy',
        targetId: toyTarget.id,
        reason: 'unsafe_toy',
        unsafeIssues: ['broken_or_sharp'],
        description: 'Bánh xe bị nứt, có cạnh sắc.',
      }),
    )
  }, 15_000)

  it.each([
    [409, 'REPORT_ALREADY_PENDING', 'Bạn đã báo cáo nội dung này và báo cáo vẫn đang chờ Admin xử lý.'],
    [429, 'REPORT_RATE_LIMITED', 'Bạn đã gửi 10 báo cáo trong 24 giờ qua. Vui lòng thử lại sau.'],
  ])('keeps the form open and shows the %s refusal inside it', async (status, code, text) => {
    create.mockRejectedValue(new ApiError(status, code, text))
    const { user, onClose } = renderModal(toyTarget)

    await user.click(screen.getByRole('radio', { name: 'Spam, quảng cáo' }))
    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), DESCRIPTION)
    await sendAndConfirm(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Gửi báo cáo' })).toBeEnabled()
  }, 15_000)

  it('shows a validation error on a field the form does not have instead of failing silently', async () => {
    create.mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.', [
        { field: 'targetId', message: 'Mã không hợp lệ.' },
      ]),
    )
    const { user, onClose } = renderModal(userTarget)

    await user.click(screen.getByRole('radio', { name: 'Spam, quảng cáo' }))
    await user.type(screen.getByRole('textbox', { name: /Mô tả/ }), DESCRIPTION)
    await sendAndConfirm(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Dữ liệu không hợp lệ.')
    expect(onClose).not.toHaveBeenCalled()
  }, 15_000)
})
