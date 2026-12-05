import { getAccessToken, getStoredUser } from './token-storage'

export type CurrentRole = 'ADMIN' | 'USER'

// Claims of the stored access token. The token is only decoded for routing and for telling
// "my order / my toy" apart in the UI; the backend still checks every request.
function readTokenClaims(): { role?: unknown; userId?: unknown } | null {
  const token = getAccessToken()
  const payload = token?.split('.')[1]
  if (!payload) return null
  try {
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: unknown; userId?: unknown }
  } catch {
    return null
  }
}

export function getCurrentRole(): CurrentRole | null {
  const role = readTokenClaims()?.role
  return role === 'ADMIN' || role === 'USER' ? role : null
}

/**
 * Id của người đang đăng nhập: lấy từ thông tin lưu lúc đăng nhập, nếu thiếu (phiên cũ chỉ lưu token)
 * thì đọc claim `userId` của access token. Không gọi /users/profile nên dùng được cả với Admin.
 */
export function getCurrentUserId(): string | null {
  const storedId = getStoredUser()?.id
  if (storedId) return storedId
  const userId = readTokenClaims()?.userId
  return typeof userId === 'string' && userId ? userId : null
}
