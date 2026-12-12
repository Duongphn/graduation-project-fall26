import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRouteError } from './app-route-error'
import { reloadOnceForNewVersion } from './chunk-reload'

vi.mock('./chunk-reload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./chunk-reload')>()),
  reloadOnceForNewVersion: vi.fn(),
}))

const reloadOnce = vi.mocked(reloadOnceForNewVersion)

const renderWithError = (error: Error) => {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        errorElement: <AppRouteError />,
        lazy: async () => {
          throw error
        },
      },
    ],
    { initialEntries: ['/'] },
  )
  return render(<RouterProvider router={router} />)
}

describe('AppRouteError', () => {
  beforeEach(() => reloadOnce.mockReset())

  it('lỗi thiếu chunk: tự tải lại trang một lần', async () => {
    reloadOnce.mockReturnValue(true)
    renderWithError(new TypeError('Failed to fetch dynamically imported module: /assets/chat-page-old.js'))
    await vi.waitFor(() => expect(reloadOnce).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Đã có lỗi xảy ra')).toBeNull()
  })

  it('lỗi thiếu chunk mà vừa tải lại rồi: hiện thông báo bản mới và nút Tải lại', async () => {
    reloadOnce.mockReturnValue(false)
    renderWithError(new TypeError('Failed to fetch dynamically imported module: /assets/chat-page-old.js'))
    expect(await screen.findByText('ToyFlow vừa có phiên bản mới')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tải lại trang' })).toBeTruthy()
  })

  it('lỗi khác: không tự tải lại, hiện trang lỗi chung', async () => {
    renderWithError(new Error('boom'))
    expect(await screen.findByText('Đã có lỗi xảy ra')).toBeTruthy()
    expect(reloadOnce).not.toHaveBeenCalled()
  })
})
