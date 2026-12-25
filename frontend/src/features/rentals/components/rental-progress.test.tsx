import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { RentalStatus } from '../rental-orders-api'
import { RentalProgress } from './rental-progress'

// DEF-ST-19, R03 III.4.1.2 (1)
describe('RentalProgress', () => {
  it.each([
    ['PENDING', 0],
    ['ACCEPTED', 1],
    ['PAID', 2],
    ['SHIPPING', 3],
    ['IN_USE', 4],
    ['RETURNING', 5],
    ['COMPLETED', 7],
  ] as [RentalStatus, number][])('%s: %i of seven steps ticked', (status, done) => {
    render(<RentalProgress status={status} />)
    const steps = screen.getAllByRole('listitem')
    expect(steps).toHaveLength(7)
    expect(screen.queryAllByText(/đã xong/)).toHaveLength(done)
    expect(steps[Math.min(done, 6)]).toHaveAttribute('aria-current', 'step')
  })

  it('shows a warning instead of the bar while in dispute', () => {
    render(<RentalProgress status="DISPUTING" />)
    expect(screen.getByRole('status')).toHaveTextContent('Đơn đang khiếu nại')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it.each(['REJECTED', 'CANCELLED', 'EXPIRED'] as RentalStatus[])('%s: no bar', (status) => {
    const { container } = render(<RentalProgress status={status} />)
    expect(container).toBeEmptyDOMElement()
  })
})
