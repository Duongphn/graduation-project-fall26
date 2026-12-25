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

  const manual = (extra: object) => ({
    ...mutationBase,
    data: { status: 'NEEDS_MANUAL_REVIEW', message: 'cần kiểm tra bằng mắt', cached: false, ...extra },
  })

  // DEF-ST-98: dịch vụ AI lỗi không được gọi là "chưa đủ tin cậy".
  it.each([
    ['GEMINI_ERROR', /Dịch vụ AI đang gián đoạn/],
    ['INVALID_RESPONSE', /Dịch vụ AI đang gián đoạn/],
    ['IMAGE_DOWNLOAD_FAILED', /Dịch vụ AI đang gián đoạn/],
    [undefined, /Dịch vụ AI đang gián đoạn/],
    ['FEATURE_DISABLED', /đang tạm tắt/],
    ['MISSING_PHOTOS', /Chưa đủ ảnh giao và ảnh trả/],
  ])('nói riêng khi AI không trả lời được (%s)', (reason, text) => {
    useRentalDamageAssessment.mockReturnValue(manual({ reason }))
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByText(/chưa đủ tin cậy/)).not.toBeInTheDocument()
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument()
  })

  it('request lỗi cũng báo dịch vụ AI gián đoạn', () => {
    useRentalDamageAssessment.mockReturnValue({ ...mutationBase, isError: true, data: undefined })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText(/Dịch vụ AI đang gián đoạn/)).toBeInTheDocument()
  })

  it.each([
    ['POOR_IMAGE_QUALITY', 0.35, /Ảnh tối, mờ/, 'Độ tin cậy 35% (dưới ngưỡng 80%)'],
    ['NOT_SAME_TOY', 0.9, /cùng một món/, 'Độ tin cậy 90% (ngưỡng 80%)'],
    ['NOT_COMPARABLE', 0.8, /khác góc/, 'Độ tin cậy 80% (ngưỡng 80%)'],
    ['POOR_IMAGE_QUALITY', undefined, /Ảnh tối, mờ/, 'AI chỉ đưa ra gợi ý khi độ tin cậy từ 80% trở lên.'],
  ])('nêu lý do, độ tin cậy và ngưỡng khi AI trả lời %s (%s)', (reason, confidence, text, note) => {
    useRentalDamageAssessment.mockReturnValue(manual({ reason, confidence, threshold: 0.8 }))
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.getByText(/để quản trị viên ToyFlow xem xét/)).toBeInTheDocument()
  })

  it('trang Admin đang xử lý khiếu nại không hiện lời dành cho chủ đồ', () => {
    useRentalDamageAssessment.mockReturnValue(manual({ reason: 'LOW_CONFIDENCE', confidence: 0.6, threshold: 0.8 }))
    render(<AiDamageAssessmentCard orderId="order-1" audience="admin" />)
    expect(screen.getByText(/Quản trị viên tự đối chiếu ảnh/)).toBeInTheDocument()
    expect(screen.getByText('Độ tin cậy 60% (dưới ngưỡng 80%)')).toBeInTheDocument()
    expect(screen.queryByText(/kiểm tra đồ chơi trực tiếp|hỗ trợ bạn kiểm tra/)).not.toBeInTheDocument()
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
