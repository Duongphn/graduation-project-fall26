import { queryOptions } from '@tanstack/react-query'

import { fetchRelistDraft, fetchToyBox, type ToyBoxFilter } from './toy-box-api'

export const TOY_BOX_ROOT_KEY = ['toy-box'] as const

/** `?filter=outgrown` (tab "Bé đã lớn"); giá trị khác là tất cả */
export const parseToyBoxFilter = (searchParams: URLSearchParams): ToyBoxFilter =>
  searchParams.get('filter') === 'outgrown' ? 'outgrown' : 'all'

export const toyBoxQuery = (filter: ToyBoxFilter) =>
  queryOptions({
    queryKey: [...TOY_BOX_ROOT_KEY, 'list', filter] as const,
    queryFn: () => fetchToyBox(filter),
  })

export const relistDraftQuery = (itemId: string) =>
  queryOptions({
    queryKey: [...TOY_BOX_ROOT_KEY, 'relist-draft', itemId] as const,
    queryFn: () => fetchRelistDraft(itemId),
    // Bản nháp chỉ dùng để mở form: không cần tải lại khi quay lại tab
    staleTime: 5 * 60_000,
  })
