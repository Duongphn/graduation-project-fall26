import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { DonationDecisionCard } from './donation-decision-card'

describe('DonationDecisionCard', () => {
  it('accepts only after "Xác nhận" in the confirmation dialog', async () => {
    const onAccept = vi.fn()
    const user = userEvent.setup()
    renderWithProviders(
      <DonationDecisionCard
        requesterName="Lan"
        message={null}
        accepting={false}
        rejecting={false}
        onAccept={onAccept}
        onReject={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Đồng ý tặng/ }))
    expect(await screen.findAllByText('Xác nhận đồng ý tặng cho Lan?')).not.toHaveLength(0)
    expect(onAccept).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(onAccept).toHaveBeenCalledTimes(1)
  })
})
