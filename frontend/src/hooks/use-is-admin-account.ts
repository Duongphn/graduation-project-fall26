import { useSyncExternalStore } from 'react'
import { getCurrentRole } from '../services/current-role'
import { subscribeAccessToken } from '../services/token-storage'

const getIsAdminAccount = () => getCurrentRole() === 'ADMIN'

/**
 * Đang đăng nhập bằng tài khoản Admin. Tin nhắn và yêu thích chỉ dành cho người dùng: server
 * trả 403 cho token Admin, nên không gọi các API đó khi là Admin.
 */
export function useIsAdminAccount(): boolean {
  return useSyncExternalStore(subscribeAccessToken, getIsAdminAccount)
}
