import { describe, expect, it, vi } from 'vitest'

import { isChunkLoadError, reloadOnceForNewVersion } from './chunk-reload'

const memoryStorage = () => {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('isChunkLoadError', () => {
  it('nhận ra lỗi thiếu chunk của Chrome, Firefox và Safari', () => {
    expect(
      isChunkLoadError(
        new TypeError('Failed to fetch dynamically imported module: https://x/assets/chat-page-Bc.js'),
      ),
    ).toBe(true)
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
  })

  it('không coi lỗi khác là lỗi chunk', () => {
    expect(isChunkLoadError(new Error('Network Error'))).toBe(false)
    expect(isChunkLoadError({ status: 404 })).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })
})

describe('reloadOnceForNewVersion', () => {
  it('tải lại lần đầu, không tải lại lần nữa trong 10 giây, được tải lại sau 10 giây', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    expect(reloadOnceForNewVersion(storage, reload, 100_000)).toBe(true)
    expect(reloadOnceForNewVersion(storage, reload, 105_000)).toBe(false)
    expect(reloadOnceForNewVersion(storage, reload, 111_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
