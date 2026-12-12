// Sau mỗi lần deploy, Vite đổi tên các chunk (vd. chat-page-<hash>.js) và Vercel xoá bản cũ.
// Tab mở từ trước deploy vẫn đi tìm chunk cũ nên lỗi "Failed to fetch dynamically imported module".
// Cách xử lý: tải lại trang một lần để lấy index.html mới; có mốc thời gian để không tải lại vòng vòng.

const RELOAD_KEY = 'tf-chunk-reload-at'
const RELOAD_GAP_MS = 10_000

const CHUNK_ERROR_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'Importing a module script failed',
  'Unable to preload CSS',
]

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}

// Trả về true nếu đã gọi tải lại; false nếu vừa tải lại cách đây chưa đến 10 giây (tránh lặp).
export function reloadOnceForNewVersion(
  storage: Pick<Storage, 'getItem' | 'setItem'> = window.sessionStorage,
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  const last = Number(storage.getItem(RELOAD_KEY) ?? 0)
  if (now - last < RELOAD_GAP_MS) return false
  storage.setItem(RELOAD_KEY, String(now))
  reload()
  return true
}
