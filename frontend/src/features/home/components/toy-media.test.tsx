import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ToyGallery } from '../../toy-catalog/components/toy-gallery'
import { ToyMedia } from './toy-media'

const PNG = 'https://res.cloudinary.com/mhxted5w/image/upload/v1/toyflow/toys/a.png'

describe('Ảnh đồ chơi nhẹ hơn (DEF-ST-122)', () => {
  it('thẻ trong lưới: ảnh Cloudinary thu nhỏ, có srcSet/sizes, tải lười', () => {
    render(<ToyMedia imageUrl={PNG} alt="Xe cứu hỏa" />)
    const img = screen.getByRole('img', { name: 'Xe cứu hỏa' })
    expect(img).toHaveAttribute('src', expect.stringContaining('/image/upload/f_auto,q_auto,c_limit,w_320/v1/'))
    expect(img.getAttribute('srcset')).toContain('w_640/v1/toyflow/toys/a.png 640w')
    expect(img).toHaveAttribute('sizes', expect.stringContaining('240px'))
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('fetchpriority', 'auto')
  })

  it('ảnh ưu tiên (priority): tải ngay, fetchpriority cao', () => {
    render(<ToyMedia imageUrl={PNG} alt="Xe" priority />)
    const img = screen.getByRole('img', { name: 'Xe' })
    expect(img).toHaveAttribute('loading', 'eager')
    expect(img).toHaveAttribute('fetchpriority', 'high')
  })

  it('ảnh ngoài Cloudinary giữ nguyên URL, không srcSet', () => {
    render(<ToyMedia imageUrl="https://picsum.photos/seed/a/600/600" alt="Búp bê" />)
    const img = screen.getByRole('img', { name: 'Búp bê' })
    expect(img).toHaveAttribute('src', 'https://picsum.photos/seed/a/600/600')
    expect(img).not.toHaveAttribute('srcset')
  })

  it('trang chi tiết: ảnh đầu tải ngay với ưu tiên cao, ảnh sau và ảnh nhỏ tải lười', () => {
    const images = [
      { url: PNG, publicId: 'a' },
      { url: PNG.replace('a.png', 'b.png'), publicId: 'b' },
    ]
    const { container } = render(<ToyGallery images={images} title="Xe" />)
    const first = screen.getByRole('img', { name: 'Xe, ảnh 1 trên 2' })
    const second = screen.getByRole('img', { name: 'Xe, ảnh 2 trên 2' })
    expect(first).toHaveAttribute('loading', 'eager')
    expect(first).toHaveAttribute('fetchpriority', 'high')
    expect(first).toHaveAttribute('src', expect.stringContaining('c_limit,w_800/'))
    expect(second).toHaveAttribute('loading', 'lazy')
    const thumbs = container.querySelectorAll('.toy-gallery__thumb img')
    expect(thumbs).toHaveLength(2)
    expect(thumbs[0]).toHaveAttribute('src', expect.stringContaining('c_limit,w_80/'))
  })
})
