import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendPhotos, SHRINK_OVER_BYTES } from './shrink-image'

const photo = (name: string, size: number, type = 'image/jpeg') => new File([new Uint8Array(size)], name, { type })
const BIG = SHRINK_OVER_BYTES + 1

function mockCanvas(width: number, height: number, outputSize: number) {
  const close = vi.fn()
  const drawImage = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width, height, close })))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob([new Uint8Array(outputSize)], { type: 'image/jpeg' })),
  )
  return { close, drawImage }
}

const send = async (files: File[]) => {
  const form = new FormData()
  await appendPhotos(form, 'photos', files)
  return form.getAll('photos') as File[]
}

describe('appendPhotos', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('thu nhỏ ảnh lớn còn cạnh dài 2000 px, đổi sang JPG và giữ thứ tự', async () => {
    const { close, drawImage } = mockCanvas(3000, 4000, 1000)
    const sent = await send([photo('to.PNG', BIG, 'image/png'), photo('nho.webp', 10, 'image/webp')])
    expect(sent.map((f) => [f.name, f.type, f.size])).toEqual([
      ['to.jpg', 'image/jpeg', 1000],
      ['nho.webp', 'image/webp', 10],
    ])
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(expect.anything(), 0, 0, 1500, 2000)
    expect(close).toHaveBeenCalledOnce()
  })

  it('không phóng to ảnh vốn nhỏ hơn 2000 px', async () => {
    const { drawImage } = mockCanvas(1200, 800, 1000)
    await send([photo('a.jpg', BIG)])
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1200, 800)
  })

  it('ảnh vừa đúng mức thì gửi nguyên bản', async () => {
    mockCanvas(3000, 4000, 1000)
    expect((await send([photo('a.jpg', SHRINK_OVER_BYTES)]))[0].size).toBe(SHRINK_OVER_BYTES)
    expect(createImageBitmap).not.toHaveBeenCalled()
  })

  it('bản thu nhỏ nặng hơn bản gốc thì gửi bản gốc', async () => {
    mockCanvas(1000, 1000, BIG + 1)
    expect((await send([photo('a.jpg', BIG)]))[0].size).toBe(BIG)
  })

  it('trình duyệt không đọc được ảnh hoặc không hỗ trợ thì gửi bản gốc', async () => {
    expect((await send([photo('a.jpg', BIG)]))[0].size).toBe(BIG)
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('ảnh hỏng')))
    expect((await send([photo('a.jpg', BIG)]))[0].size).toBe(BIG)
  })
})
