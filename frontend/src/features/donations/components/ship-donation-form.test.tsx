import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { ShipDonationForm } from './ship-donation-form'

// The upload itself is not tested here: one click adds a photo.
vi.mock('../../../components/common', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/common')>()),
  ImageUploader: ({ onChange }: { onChange: (photos: unknown[]) => void }) => (
    <button type="button" onClick={() => onChange([{ publicId: 'p1', url: 'https://x.test/p1.png', format: 'png' }])}>
      Thêm ảnh
    </button>
  ),
}))

const MSG52 = 'Vui lòng chọn mang đến hoặc gửi qua vận chuyển.'

const renderForm = (props: Partial<ComponentProps<typeof ShipDonationForm>> = {}) => {
  const onSubmit = vi.fn()
  renderWithProviders(
    <ShipDonationForm
      receiverName="Mái ấm Hoa Sen"
      allowedMethods={['CARRIER', 'SELF']}
      loading={false}
      onSubmit={onSubmit}
      {...props}
    />,
  )
  return { onSubmit, user: userEvent.setup() }
}

// DEF-ST-09, R03 III.5.2.2 (7), GB-58
describe('ShipDonationForm: handover method', () => {
  it('chooses no method for the donor and shows MSG52 when none is picked', async () => {
    const { onSubmit, user } = renderForm()
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Thêm ảnh' }))
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã gửi hàng' }))

    expect(await screen.findByText(MSG52)).toBeInTheDocument()
    expect(screen.queryByText('Xác nhận đã gửi đồ chơi?')).not.toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('offers only what the receiving point accepts', async () => {
    const { onSubmit, user } = renderForm({ allowedMethods: ['SELF'], requestedMethod: 'drop_off' })
    expect(screen.queryByRole('radio', { name: 'Gửi qua đơn vị vận chuyển' })).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Tự mang đến tận nơi' })).not.toBeChecked()
    expect(screen.getByText('Bạn đã chọn khi gửi yêu cầu: Mang đến điểm nhận.')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Tự mang đến tận nơi' }))
    await user.click(screen.getByRole('button', { name: 'Thêm ảnh' }))
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã gửi hàng' }))
    await user.click(await screen.findByRole('button', { name: 'Xác nhận' }))

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        handoverMethod: 'drop_off',
        photos: [{ publicId: 'p1', format: 'png' }],
      }),
    )
  })

  it('shows the carrier fields only once the carrier is picked', async () => {
    const { user } = renderForm({ allowedMethods: ['CARRIER'] })
    expect(screen.queryByText('Mã vận đơn')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Gửi qua đơn vị vận chuyển' }))
    expect(screen.getByText('Mã vận đơn')).toBeInTheDocument()
  })
})
