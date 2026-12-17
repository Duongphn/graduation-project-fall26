import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useIsAdminAccount } from '../../hooks/use-is-admin-account'
import { useIsSignedIn } from '../../hooks/use-is-signed-in'
import { apiDelete, apiGet, apiPut } from '../../services/http'
import type { PublicToy } from '../home/home-api'

export interface FavoritesList {
  /** Tin đã lưu còn hiển thị, mới lưu trước */
  items: PublicToy[]
  /** Số tin đã lưu nhưng nay đã ẩn, bị gỡ hoặc đã bán */
  hiddenCount: number
}

export const favoriteKeys = {
  all: ['favorites'] as const,
  ids: () => [...favoriteKeys.all, 'ids'] as const,
  list: () => [...favoriteKeys.all, 'list'] as const,
}

/**
 * Trước khi có API, nút ♡ lưu id ở localStorage. Lần đầu tải danh sách sau khi đăng nhập,
 * chuyển các id đó lên tài khoản rồi xoá bản ở trình duyệt để người dùng không mất món đã lưu.
 */
const LEGACY_STORAGE_KEY = 'toyflow-favorites'

async function moveLegacyFavoritesToAccount(): Promise<void> {
  let ids: unknown
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!raw) return
    ids = JSON.parse(raw)
  } catch {
    ids = []
  }
  if (Array.isArray(ids)) {
    // Tin đã ẩn hoặc id hỏng bị server từ chối: bỏ qua, không chặn việc tải danh sách
    await Promise.allSettled(
      ids.filter((id): id is string => typeof id === 'string').map((id) => apiPut(`/favorites/${id}`)),
    )
  }
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // Storage bị chặn: không có gì để dọn
  }
}

/** Id các tin đã lưu, để tô ♡ trên thẻ đồ chơi. Chỉ gọi khi đã đăng nhập. */
export const favoriteIdsQuery = queryOptions({
  queryKey: favoriteKeys.ids(),
  queryFn: async () => {
    await moveLegacyFavoritesToAccount()
    return apiGet<string[]>('/favorites/ids')
  },
  staleTime: 5 * 60_000,
  retry: false,
})

export const favoritesListQuery = queryOptions({
  queryKey: favoriteKeys.list(),
  queryFn: () => apiGet<FavoritesList>('/favorites'),
  staleTime: 30_000,
})

/** Số lượng sản phẩm đang tim yêu thích của tài khoản người dùng (0 nếu chưa đăng nhập hoặc là Admin). */
export function useFavoriteCount(): number {
  const isSignedIn = useIsSignedIn()
  const isAdminAccount = useIsAdminAccount()
  const { data } = useQuery({ ...favoriteIdsQuery, enabled: isSignedIn && !isAdminAccount })
  return isSignedIn && !isAdminAccount ? (data?.length ?? 0) : 0
}

/**
 * Lưu hoặc bỏ lưu một tin. ♡ đổi màu ngay (cập nhật lạc quan), lỗi thì trả lại như cũ;
 * xong thì tải lại danh sách để trang Yêu thích khớp với server.
 */
export function useToggleFavorite() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ toyId, save }: { toyId: string; save: boolean }) =>
      save ? apiPut<void>(`/favorites/${toyId}`) : apiDelete<void>(`/favorites/${toyId}`),
    onMutate: async ({ toyId, save }) => {
      await queryClient.cancelQueries({ queryKey: favoriteKeys.ids() })
      const previous = queryClient.getQueryData<string[]>(favoriteKeys.ids())
      queryClient.setQueryData<string[]>(favoriteKeys.ids(), (ids = []) =>
        save ? [toyId, ...ids.filter((id) => id !== toyId)] : ids.filter((id) => id !== toyId),
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(favoriteKeys.ids(), context.previous)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: favoriteKeys.all }),
  })
}
