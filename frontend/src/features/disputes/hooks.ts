import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useApiMutation } from '../../hooks/useApiMutation'
import { rentalKeys } from '../rentals/rental-orders-api'
import { disputesApi } from './api'
import type { DisputeListParams, ResolveDisputeInput } from './types'

export const disputeKeys = {
  all: ['disputes'] as const,
  list: (params: DisputeListParams) => [...disputeKeys.all, 'list', params] as const,
  detail: (id: string) => [...disputeKeys.all, 'detail', id] as const,
  // Not under `all`: a ruling must not read the chat again (each reading is audit-logged).
  conversation: (id: string) => ['dispute-conversation', id] as const,
}

export const useDisputes = (params: DisputeListParams) =>
  useQuery({
    queryKey: disputeKeys.list(params),
    queryFn: () => disputesApi.list(params),
    placeholderData: keepPreviousData,
  })

export const useDispute = (id: string) =>
  useQuery({
    queryKey: disputeKeys.detail(id),
    queryFn: () => disputesApi.detail(id),
    enabled: Boolean(id),
  })

// The server logs every reading, so the chat is read once per visit and only when asked for.
export const useDisputeConversation = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: disputeKeys.conversation(id),
    queryFn: () => disputesApi.conversation(id),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

// After a 409 (another Admin decided first, or the reply window is still open) the case is
// refetched and the backend message is shown.
export const useResolveDispute = (id: string, onSuccess?: () => void) =>
  useApiMutation({
    mutationFn: (input: ResolveDisputeInput) => disputesApi.resolve(id, input),
    successMessage: 'Đã ra phán quyết và quyết toán đơn thuê.',
    invalidate: [disputeKeys.all, rentalKeys.all],
    invalidateOnConflict: true,
    ...(onSuccess ? { onSuccess } : {}),
  })
