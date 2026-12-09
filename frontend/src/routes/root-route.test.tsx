import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RootRoute } from './root-route'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Route gốc', () => {
  it('bấm sang món đồ chơi khác ở cuối trang chi tiết: trang mới mở từ đầu', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const router = createMemoryRouter(
      [
        {
          element: <RootRoute />,
          children: [{ path: '/toys/:toyId', element: <Link to="/toys/toy-2">Đồ chơi cùng danh mục</Link> }],
        },
      ],
      { initialEntries: ['/toys/toy-1'] },
    )
    render(<RouterProvider router={router} />)
    scrollTo.mockClear()

    await userEvent.setup().click(screen.getByRole('link', { name: 'Đồ chơi cùng danh mục' }))

    expect(router.state.location.pathname).toBe('/toys/toy-2')
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('lúc chuyển trang thì nhảy thẳng lên đầu, không cuộn mượt', async () => {
    let behaviorWhenScrolled = ''
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {
      behaviorWhenScrolled = document.documentElement.style.scrollBehavior
    })
    const router = createMemoryRouter(
      [
        {
          element: <RootRoute />,
          children: [{ path: '/toys/:toyId', element: <Link to="/toys/toy-2">Đồ chơi cùng danh mục</Link> }],
        },
      ],
      { initialEntries: ['/toys/toy-1'] },
    )
    render(<RouterProvider router={router} />)

    await userEvent.setup().click(screen.getByRole('link', { name: 'Đồ chơi cùng danh mục' }))

    expect(behaviorWhenScrolled).toBe('auto')
  })
})
