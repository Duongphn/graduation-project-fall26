import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../test/render'
import { useConfirmAction } from './confirm-action'

function SendButton({ onOk }: { onOk: () => unknown }) {
  const confirmAction = useConfirmAction()
  return (
    <button type="button" onClick={() => confirmAction({ title: 'Xác nhận gửi yêu cầu?', content: 'Không hoàn tác được.', onOk })}>
      Gửi yêu cầu
    </button>
  )
}

describe('useConfirmAction', () => {
  it('sends nothing until "Xác nhận" is clicked', async () => {
    const onOk = vi.fn()
    const user = userEvent.setup()
    renderWithProviders(<SendButton onOk={onOk} />)

    await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu' }))
    expect(await screen.findAllByText('Xác nhận gửi yêu cầu?')).not.toHaveLength(0)
    expect(screen.getByText('Không hoàn tác được.')).toBeInTheDocument()
    expect(onOk).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(onOk).toHaveBeenCalledTimes(1)
  })

  it('"Huỷ" closes the dialog without sending', async () => {
    const onOk = vi.fn()
    const user = userEvent.setup()
    renderWithProviders(<SendButton onOk={onOk} />)

    await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu' }))
    await user.click(await screen.findByRole('button', { name: 'Huỷ' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Xác nhận' })).not.toBeInTheDocument())
    expect(onOk).not.toHaveBeenCalled()
  })
})
