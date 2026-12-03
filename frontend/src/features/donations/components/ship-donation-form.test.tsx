import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { ShipDonationForm } from './ship-donation-form'

// UC27 – Donor marks the donation as shipped: handover method, carrier + tracking code for a
// carrier, 1–10 photos of the parcel or the handover, and an optional note.

// The real uploader signs and uploads to Cloudinary; this stand-in "uploads" one photo per click.
vi.mock('../../../components/common', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/common')>()),
  ImageUploader: ({ value, onChange }: { value: unknown[]; onChange: (photos: unknown[]) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange([
          ...value,
          { publicId: `toyflow/handovers/64a000000000000000000001/p${value.length + 1}`, url: 'blob:x', format: 'jpg' },
        ])
      }
    >
      Tải 1 ảnh ({value.length})
    </button>
  ),
}))

const renderForm = (loading = false) => {
  const onSubmit = vi.fn()
  renderWithProviders(<ShipDonationForm receiverName="Mái ấm Hoa Hồng" loading={loading} onSubmit={onSubmit} />)
  return { onSubmit, user: userEvent.setup() }
}

const submitButton = () => screen.getByRole('button', { name: /Xác nhận đã gửi hàng|Đang xác nhận/ })

const pickCarrier = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole('combobox'))
  await user.click(await screen.findByTitle(name))
}

describe('UC27 – mark the donation as shipped', () => {
  it('names the receiver and warns that the donor cannot cancel after shipping', () => {
    renderForm()
    const section = screen.getByRole('region', { name: 'Cập nhật trạng thái gửi hàng' })
    expect(section).toHaveTextContent('Mái ấm Hoa Hồng')
    expect(section).toHaveTextContent('Sau khi xác nhận đã gửi, bạn không thể tự huỷ phiếu nữa.')
  })

  it('starts with the carrier method, its carrier and tracking code fields', () => {
    renderForm()
    expect(screen.getByRole('radio', { name: 'Gửi qua đơn vị vận chuyển' })).toBeChecked()
    expect(screen.getByLabelText('Mã vận đơn')).toBeInTheDocument()
    expect(screen.getByText('Đơn vị vận chuyển')).toBeInTheDocument()
    expect(screen.getByText('Ảnh biên nhận gửi hàng / kiện hàng')).toBeInTheDocument()
  })

  it('hides the carrier fields for a drop-off and asks for a handover photo instead', async () => {
    const { user } = renderForm()
    await user.click(screen.getByRole('radio', { name: 'Tự mang đến tận nơi' }))

    expect(screen.queryByLabelText('Mã vận đơn')).not.toBeInTheDocument()
    expect(screen.queryByText('Đơn vị vận chuyển')).not.toBeInTheDocument()
    expect(screen.getByText('Ảnh lúc bàn giao đồ chơi')).toBeInTheDocument()
  })

  it('requires at least one photo and sends nothing without it', async () => {
    const { user, onSubmit } = renderForm()
    await user.click(submitButton())

    expect(await screen.findByText('Cần ít nhất 1 ảnh kiện hàng hoặc biên nhận gửi hàng.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('refuses a malformed tracking code', async () => {
    const { user, onSubmit } = renderForm()
    await user.type(screen.getByLabelText('Mã vận đơn'), 'GH#1')
    await user.click(screen.getByRole('button', { name: /Tải 1 ảnh/ }))
    await user.click(submitButton())

    expect(await screen.findByText('Mã vận đơn gồm 6–30 ký tự chữ, số hoặc dấu gạch ngang.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('sends a carrier handover with the carrier, the tracking code in upper case, the photos and the note', async () => {
    const { user, onSubmit } = renderForm()
    await pickCarrier(user, 'Viettel Post')
    await user.type(screen.getByLabelText('Mã vận đơn'), 'vtp-12345678')
    await user.click(screen.getByRole('button', { name: /Tải 1 ảnh/ }))
    await user.click(screen.getByRole('button', { name: /Tải 1 ảnh/ }))
    await user.type(screen.getByLabelText('Lời nhắn cho bên nhận'), '  Hàng dễ vỡ  ')
    await user.click(submitButton())

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({
      handoverMethod: 'carrier',
      carrierName: 'Viettel Post',
      trackingCode: 'VTP-12345678',
      photos: [
        { publicId: 'toyflow/handovers/64a000000000000000000001/p1', format: 'jpg' },
        { publicId: 'toyflow/handovers/64a000000000000000000001/p2', format: 'jpg' },
      ],
      note: 'Hàng dễ vỡ',
    })
  }, 15_000)

  it('accepts a carrier handover without the optional carrier and tracking code', async () => {
    const { user, onSubmit } = renderForm()
    await user.click(screen.getByRole('button', { name: /Tải 1 ảnh/ }))
    await user.click(submitButton())

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({
      handoverMethod: 'carrier',
      photos: [{ publicId: 'toyflow/handovers/64a000000000000000000001/p1', format: 'jpg' }],
    })
  })

  it('sends a drop-off without carrier fields even if some were typed before switching', async () => {
    const { user, onSubmit } = renderForm()
    await user.type(screen.getByLabelText('Mã vận đơn'), 'GHN12345678')
    await user.click(screen.getByRole('radio', { name: 'Tự mang đến tận nơi' }))
    await user.click(screen.getByRole('button', { name: /Tải 1 ảnh/ }))
    await user.click(submitButton())

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    const input = onSubmit.mock.calls[0]?.[0]
    expect(input).toMatchObject({ handoverMethod: 'drop_off' })
    expect(input).not.toHaveProperty('trackingCode')
    expect(input).not.toHaveProperty('carrierName')
  })

  it('locks the button while the confirmation is being sent', () => {
    renderForm(true)
    expect(submitButton()).toBeDisabled()
    expect(submitButton()).toHaveTextContent('Đang xác nhận…')
    expect(within(screen.getByRole('region', { name: 'Cập nhật trạng thái gửi hàng' })).getByLabelText('Mã vận đơn')).toBeDisabled()
  })
})
