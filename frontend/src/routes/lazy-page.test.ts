import { describe, expect, it } from 'vitest'

import { isChunkLoadError } from './chunk-reload'
import { lazyPage } from './lazy-page'

describe('lazyPage', () => {
  it('trả về component theo tên export', async () => {
    const Page = () => null
    const route = lazyPage(async () => ({ Page }), 'Page')
    expect(await (route.lazy as () => Promise<unknown>)()).toEqual({ Component: Page })
  })

  it('import trả về rỗng (chunk cũ bị xoá): ném lỗi chunk để route gốc tải lại trang', async () => {
    const route = lazyPage(async () => undefined as unknown as { Page: () => null }, 'Page')
    const error = await (route.lazy as () => Promise<unknown>)().catch((e: unknown) => e)
    expect(isChunkLoadError(error)).toBe(true)
  })
})
