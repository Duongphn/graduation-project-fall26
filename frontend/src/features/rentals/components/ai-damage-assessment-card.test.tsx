import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiDamageAssessmentCard } from './ai-damage-assessment-card'

const useRentalDamageAssessment = vi.fn()
const useLatestRentalDamageAssessment = vi.fn()
vi.mock('../rental-orders-api', () => ({
  useRentalDamageAssessment: (...args: unknown[]) => useRentalDamageAssessment(...args),
  useLatestRentalDamageAssessment: (...args: unknown[]) => useLatestRentalDamageAssessment(...args),
}))

const mutationBase = { isPending: false, isError: false, mutate: vi.fn() }
const queryBase = { isLoading: false, data: null }

describe('AiDamageAssessmentCard', () => {
  beforeEach(() => {
    useRentalDamageAssessment.mockReset()
    useLatestRentalDamageAssessment.mockReset()
    useLatestRentalDamageAssessment.mockReturnValue({ ...queryBase })
  })

  it('khi cần xem bằng mắt do lỗi hệ thống không hiển thị summary hay finding', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: { status: 'NEEDS_MANUAL_REVIEW', message: 'cần kiểm tra bằng mắt', reason: 'GEMINI_ERROR', cached: false },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^cần kiểm tra bằng mắt$/)
    expect(screen.queryByText(/Độ tin cậy/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument()
  })

  it('khi độ tin cậy dưới ngưỡng 80% hiển thị độ tin cậy và ngưỡng và ẩn nút Thử lại', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: {
        status: 'NEEDS_MANUAL_REVIEW',
        message: 'cần kiểm tra bằng mắt',
        reason: 'LOW_CONFIDENCE',
        confidence: 0.72,
        threshold: 0.8,
        cached: false,
      },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^cần kiểm tra bằng mắt$/)
    expect(screen.getByText('Độ tin cậy 72% (dưới ngưỡng 80%)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument()
  })

  it('khi dưới ngưỡng khuyên chủ đồ báo hư hỏng để quản trị viên xem xét', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: { status: 'NEEDS_MANUAL_REVIEW', message: 'cần kiểm tra bằng mắt', reason: 'LOW_CONFIDENCE', confidence: 0.6, threshold: 0.8, cached: false },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText(/để quản trị viên ToyFlow xem xét/)).toBeInTheDocument()
  })

  it('ở hồ sơ khiếu nại của Admin nhắc quản trị viên tự đối chiếu ảnh', () => {
    useRentalDamageAssessment.mockReturnValue({ ...mutationBase })
    useLatestRentalDamageAssessment.mockReturnValue({
      ...queryBase,
      data: { status: 'NEEDS_MANUAL_REVIEW', message: 'cần kiểm tra bằng mắt', reason: 'POOR_IMAGE_QUALITY', cached: true },
    })
    render(<AiDamageAssessmentCard orderId="order-1" readOnly />)
    expect(screen.getByText(/Quản trị viên tự đối chiếu ảnh/)).toBeInTheDocument()
  })

  it('khi hết lượt thử lại thì ẩn nút Thử lại và hiện thông báo hết lượt', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: {
        status: 'NEEDS_MANUAL_REVIEW',
        message: 'cần kiểm tra bằng mắt',
        reason: 'GEMINI_ERROR',
        attempts: 3,
        maxAttempts: 3,
        attemptsExhausted: true,
        cached: true,
      },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument()
    expect(screen.getByText('Đã hết lượt thử lại AI cho đơn này.')).toBeInTheDocument()
  })

  it('khi request lỗi cũng chỉ hiện yêu cầu kiểm tra bằng mắt và có nút Thử lại', () => {
    const mutate = vi.fn()
    useRentalDamageAssessment.mockReturnValue({ ...mutationBase, isError: true, data: undefined, mutate })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^cần kiểm tra bằng mắt$/)
    expect(screen.queryByRole('button', { name: /Phân tích ảnh/ })).not.toBeInTheDocument()
    screen.getByRole('button', { name: 'Thử lại' }).click()
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('hiển thị gợi ý và confidence khi backend xác nhận đủ 80%', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: {
        status: 'COMPLETED',
        assessment: 'POSSIBLE_DAMAGE',
        confidence: 0.84,
        summary: 'Có dấu hiệu trầy ở cạnh phải.',
        findings: [{ category: 'SCRATCH', severity: 'LOW', description: 'Vết trầy nhỏ.', deliveryPhotoIndexes: [1], returnPhotoIndexes: [2] }],
        disclaimer: 'Kết quả AI chỉ mang tính gợi ý.',
        cached: false,
      },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText('Độ tin cậy 84%')).toBeInTheDocument()
    expect(screen.getByText('Vết trầy nhỏ.')).toBeInTheDocument()
    expect(screen.getByText('Kết quả AI chỉ mang tính gợi ý.')).toBeInTheDocument()
  })

  it('hiển thị kết quả đã lưu khi tải lại trang', () => {
    useRentalDamageAssessment.mockReturnValue({ ...mutationBase, data: undefined })
    useLatestRentalDamageAssessment.mockReturnValue({
      isLoading: false,
      data: {
        status: 'COMPLETED',
        assessment: 'NO_VISIBLE_DAMAGE',
        confidence: 0.91,
        summary: 'Đồ chơi nguyên vẹn.',
        findings: [],
        disclaimer: 'Kết quả AI chỉ mang tính gợi ý.',
        cached: true,
      },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText('Chưa thấy hư hỏng rõ ràng')).toBeInTheDocument()
    expect(screen.getByText('Độ tin cậy 91%')).toBeInTheDocument()
  })
})
