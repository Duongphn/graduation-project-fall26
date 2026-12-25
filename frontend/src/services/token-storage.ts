const ACCESS_TOKEN_KEY = 'toyflow-access-token'
const REFRESH_TOKEN_KEY = 'toyflow-refresh-token'
const USER_KEY = 'toyflow-user'

interface StoredTokens {
  accessToken: string
  refreshToken: string
}

/** Thông tin hiển thị của người đang đăng nhập, lấy từ phản hồi đăng nhập/đăng ký */
export interface StoredUser {
  id: string
  fullName: string
  /** Ảnh đại diện hiện ở nút tài khoản trên header (R03 UC03) */
  avatar?: string
}

/** Sự kiện báo token vừa đổi trong tab hiện tại (sự kiện `storage` chỉ báo thay đổi từ tab khác) */
const TOKEN_CHANGE_EVENT = 'toyflow:access-token-change'

const notifyTokenChange = () => window.dispatchEvent(new Event(TOKEN_CHANGE_EVENT))

/** "Ghi nhớ đăng nhập" → localStorage (giữ qua phiên), ngược lại → sessionStorage (mất khi đóng tab) */
export function saveAuthTokens({ accessToken, refreshToken }: StoredTokens, remember: boolean) {
  clearAuthTokens()
  const storage = remember ? localStorage : sessionStorage
  storage.setItem(ACCESS_TOKEN_KEY, accessToken)
  storage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  notifyTokenChange()
}

/** Lưu phiên kèm thông tin hiển thị của người dùng */
export function saveSession(
  session: { accessToken: string; refreshToken?: string; user: StoredUser },
  remember: boolean,
) {
  clearAuthTokens()
  const storage = remember ? localStorage : sessionStorage
  storage.setItem(ACCESS_TOKEN_KEY, session.accessToken)
  if (session.refreshToken) storage.setItem(REFRESH_TOKEN_KEY, session.refreshToken)
  const { id, fullName, avatar } = session.user
  storage.setItem(USER_KEY, JSON.stringify({ id, fullName, avatar }))
  notifyTokenChange()
}

/** Hồ sơ vừa tải hoặc vừa đổi: cập nhật tên và ảnh đang lưu để header hiện đúng ngay, không cần đăng nhập lại */
export function updateStoredUser(patch: Partial<StoredUser>) {
  const current = getStoredUser()
  // Có id thì phải đúng người đang đăng nhập (có thể vừa đổi tài khoản trong lúc chờ API)
  if (!current || (patch.id && patch.id !== current.id)) return
  const next = { ...current, ...patch }
  if (next.fullName === current.fullName && next.avatar === current.avatar) return
  const storage = localStorage.getItem(USER_KEY) !== null ? localStorage : sessionStorage
  storage.setItem(USER_KEY, JSON.stringify(next))
  notifyTokenChange()
}

/** Sau khi làm mới token: ghi đè cặp token ở đúng nơi đang lưu, giữ nguyên thông tin người dùng */
export function replaceAuthTokens({ accessToken, refreshToken }: StoredTokens) {
  const storage = localStorage.getItem(REFRESH_TOKEN_KEY) !== null ? localStorage : sessionStorage
  storage.setItem(ACCESS_TOKEN_KEY, accessToken)
  storage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  notifyTokenChange()
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY) ?? sessionStorage.getItem(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY) ?? sessionStorage.getItem(REFRESH_TOKEN_KEY)
}

/** Phiên đăng nhập cũ (trước khi lưu kèm user) trả về null: giao diện chỉ thiếu tên, không lỗi */
export function getStoredUser(): StoredUser | null {
  const raw = localStorage.getItem(USER_KEY) ?? sessionStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    const user = JSON.parse(raw) as Partial<StoredUser>
    if (typeof user.id !== 'string' || typeof user.fullName !== 'string') return null
    return {
      id: user.id,
      fullName: user.fullName,
      ...(typeof user.avatar === 'string' && user.avatar ? { avatar: user.avatar } : {}),
    }
  } catch {
    return null
  }
}

export function clearAuthTokens() {
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem(ACCESS_TOKEN_KEY)
    storage.removeItem(REFRESH_TOKEN_KEY)
    storage.removeItem(USER_KEY)
  }
  notifyTokenChange()
}

/** Tên cũ của clearAuthTokens */
export const clearAccessToken = clearAuthTokens

/** Đăng ký nghe thay đổi đăng nhập/đăng xuất (cả tab này lẫn tab khác) — dùng với useSyncExternalStore */
export function subscribeAccessToken(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ACCESS_TOKEN_KEY || event.key === USER_KEY) onChange()
  }
  window.addEventListener(TOKEN_CHANGE_EVENT, onChange)
  window.addEventListener('storage', handleStorage)
  return () => {
    window.removeEventListener(TOKEN_CHANGE_EVENT, onChange)
    window.removeEventListener('storage', handleStorage)
  }
}
