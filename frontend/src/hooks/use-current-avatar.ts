import { useState, useSyncExternalStore } from 'react'
import { getStoredUser, subscribeAccessToken } from '../services/token-storage'

const getAvatar = () => getStoredUser()?.avatar

/** Ảnh đại diện của người đang đăng nhập, tự cập nhật khi đổi ảnh ở tab này hoặc tab khác; ảnh lỗi thì bỏ qua */
export function useCurrentAvatar(): { url: string | undefined; onError: () => void } {
  const url = useSyncExternalStore(subscribeAccessToken, getAvatar)
  const [failedUrl, setFailedUrl] = useState<string>()
  return { url: url === failedUrl ? undefined : url, onError: () => setFailedUrl(url) }
}
