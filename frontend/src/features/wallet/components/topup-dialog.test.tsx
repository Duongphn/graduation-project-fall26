import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '../../../services/api-error'
import * as session from '../topup-session'
import { walletApi } from '../wallet-api'
import { TopupDialog } from './topup-dialog'

const renderDialog = (props: Partial<Parameters<typeof TopupDialog>[0]> = {}) => {
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/wallet']}>
        <Routes>
          <Route path="/wallet" element={<TopupDialog onClose={onClose} {...props} />} />
          <Route path="/wallet/topup/payos/:code" element={<p>Trang mã QR</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { onClose }
}

describe('TopupDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
  })

  it('tops up by PayOS bank transfer QR and opens ToyFlow’s own QR page', async () => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup').mockResolvedValue({
      checkoutUrl: 'https://pay.payos.vn/web/1763600000123',
      qrCode: '000201010212',
      paymentCode: '1763600000123',
      amount: 100_000,
      status: 'pending',
      expiresAt: '2026-11-20T10:15:00.000Z',
      bankBin: '970422',
      accountNumber: 'VQRQANTED5398',
      accountName: 'LE VU CUONG',
      description: 'NAP VI 1763600000123',
    })
    renderDialog({ returnTo: '/rentals/mine/1' })

    expect(screen.getByText('Chuyển khoản QR qua PayOS')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /100\.000/ }))
    await userEvent.click(screen.getByRole('button', { name: /qua PayOS/ }))

    expect(createPayosTopup).toHaveBeenCalledWith(100_000)
    // Stays inside ToyFlow and remembers the page to come back to
    expect(await screen.findByText('Trang mã QR')).toBeInTheDocument()
    expect(session.readTopupReturn()).toBe('/rentals/mine/1')
  })

  it('formats the typed amount and blocks amounts outside the limits', async () => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup')
    renderDialog()

    const input = screen.getByLabelText('Số tiền nạp')
    await userEvent.type(input, '5000')
    expect(input).toHaveValue('5.000')

    await userEvent.click(screen.getByRole('button', { name: /Tiếp tục với/ }))
    expect(screen.getByText(/tối thiểu/)).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(createPayosTopup).not.toHaveBeenCalled()
  })

  // DEF-ST-16: "1e5" từng thành 15, "-50000" từng thành 50.000 và nạp được
  it.each([
    ['1e5', /số mũ/],
    ['-50000', /không được âm/],
    ['-1', /không được âm/],
    ['100,000', /dấu phẩy/],
    ['50k', /Chỉ nhập chữ số/],
  ])('keeps "%s" as typed, flags it at once and sends nothing', async (typed, message) => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup')
    renderDialog()

    const input = screen.getByLabelText('Số tiền nạp')
    await userEvent.type(input, typed)
    expect(input).toHaveValue(typed)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tiếp tục với PayOS' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Tiếp tục với PayOS' }))
    expect(createPayosTopup).not.toHaveBeenCalled()
  })

  it('pasting "1e5" is refused too; clearing and typing digits recovers', async () => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup').mockResolvedValue({
      checkoutUrl: 'x', qrCode: 'q', paymentCode: '1', amount: 100_000, status: 'pending', expiresAt: '2026-12-06T10:15:00.000Z',
      bankBin: '970422', accountNumber: 'A', accountName: 'B', description: 'NAP VI 1',
    })
    renderDialog()

    const input = screen.getByLabelText('Số tiền nạp')
    await userEvent.click(input)
    await userEvent.paste('1e5')
    expect(input).toHaveValue('1e5')
    expect(screen.getByText(/số mũ/)).toBeInTheDocument()

    await userEvent.clear(input)
    await userEvent.type(input, '100000')
    expect(input).toHaveValue('100.000')
    expect(input).toHaveAttribute('aria-invalid', 'false')
    await userEvent.click(screen.getByRole('button', { name: /Nạp 100\.000\s₫ qua PayOS/ }))
    expect(createPayosTopup).toHaveBeenCalledWith(100_000)
  })

  it.each([
    ['10000', '10.000', 10_000],
    ['100000000', '100.000.000', 100_000_000],
    [' 50 000 ₫', '50.000', 50_000],
  ])('accepts "%s" (shown as %s) and tops up %i', async (typed, shown, amount) => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup').mockResolvedValue({
      checkoutUrl: 'x', qrCode: 'q', paymentCode: '1', amount, status: 'pending', expiresAt: '2026-12-06T10:15:00.000Z',
      bankBin: '970422', accountNumber: 'A', accountName: 'B', description: 'NAP VI 1',
    })
    renderDialog()

    const input = screen.getByLabelText('Số tiền nạp')
    await userEvent.type(input, typed)
    expect(input).toHaveValue(shown)
    await userEvent.click(screen.getByRole('button', { name: /qua PayOS/ }))
    expect(createPayosTopup).toHaveBeenCalledWith(amount)
  })

  it('9999 and 100000001 are refused by the limits', async () => {
    const createPayosTopup = vi.spyOn(walletApi, 'createPayosTopup')
    renderDialog()

    const input = screen.getByLabelText('Số tiền nạp')
    await userEvent.type(input, '9999')
    await userEvent.click(screen.getByRole('button', { name: /Tiếp tục với/ }))
    expect(screen.getByText(/tối thiểu là 10\.000/)).toBeInTheDocument()

    await userEvent.clear(input)
    await userEvent.type(input, '100000001')
    expect(screen.getByText(/tối đa mỗi lần là 100\.000\.000/)).toBeInTheDocument()
    expect(createPayosTopup).not.toHaveBeenCalled()
  })

  it('starts from the suggested amount', () => {
    renderDialog({ initialAmount: 124_000 })
    expect(screen.getByLabelText('Số tiền nạp')).toHaveValue('124.000')
  })

  it('shows the server error and stays open', async () => {
    vi.spyOn(walletApi, 'createPayosTopup').mockRejectedValue(
      new ApiError(503, 'PAYMENT_GATEWAY_NOT_CONFIGURED', 'Cổng PayOS chưa được cấu hình.'),
    )
    renderDialog({ initialAmount: 100_000 })

    await userEvent.click(screen.getByRole('button', { name: /qua PayOS/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Cổng PayOS chưa được cấu hình.')
    expect(screen.queryByText('Trang mã QR')).not.toBeInTheDocument()
  })

  it('closes with Escape', async () => {
    const { onClose } = renderDialog()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
})
