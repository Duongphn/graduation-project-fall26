import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HERO_BANNER_SLIDES } from '../home-content'
import { HeroBannerCarousel } from './hero-banner-carousel'

const renderCarousel = () =>
  render(
    <MemoryRouter>
      <HeroBannerCarousel slides={HERO_BANNER_SLIDES} label="Dịch vụ của ToyFlow" />
    </MemoryRouter>,
  )

const activeDot = () => screen.getAllByRole('button', { name: /^Banner \d/ }).findIndex((dot) => dot.getAttribute('aria-current') === 'true')

describe('HeroBannerCarousel', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('advances on its own every 5 seconds', () => {
    renderCarousel()
    expect(activeDot()).toBe(0)
    act(() => vi.advanceTimersByTime(5_000))
    expect(activeDot()).toBe(1)
  })

  // WCAG 2.2.2: nội dung tự chuyển phải dừng được, kể cả trên màn cảm ứng không có hover
  it('stops auto-advancing after "Tạm dừng" and resumes after "Phát"', () => {
    renderCarousel()
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng banner tự động' }))
    act(() => vi.advanceTimersByTime(15_000))
    expect(activeDot()).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Phát banner tự động' }))
    act(() => vi.advanceTimersByTime(5_000))
    expect(activeDot()).toBe(1)
  })

  it('keeps slide titles out of the heading outline', () => {
    renderCarousel()
    expect(screen.queryAllByRole('heading')).toHaveLength(0)
  })
})
