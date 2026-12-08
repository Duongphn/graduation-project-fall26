import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiDamageAssessmentCard } from './ai-damage-assessment-card'

const useRentalDamageAssessment = vi.fn()
vi.mock('../rental-orders-api', () => ({ useRentalDamageAssessment: (...args: unknown[]) => useRentalDamageAssessment(...args) }))

const mutationBase = { isPending: false, isError: false, mutate: vi.fn() }

describe('AiDamageAssessmentCard', () => {
  beforeEach(() => useRentalDamageAssessment.mockReset())

  it('khi cần xem bằng mắt không hiển thị confidence, summary hay finding', () => {
    useRentalDamageAssessment.mockReturnValue({
      ...mutationBase,
      data: { status: 'NEEDS_MANUAL_REVIEW', message: 'cần kiểm tra bằng mắt', cached: false },
    })
    render(<AiDamageAssessmentCard orderId="order-1" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^cần kiểm tra bằng mắt$/)
    expect(screen.queryByText(/Độ tin cậy/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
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
})
