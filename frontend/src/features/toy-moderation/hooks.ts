import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useApiMutation } from '../../hooks/useApiMutation'
import { toyModerationApi } from './api'
import type { BulkRejectResult, SafetyChecklist, ToyModerationFilters, ToyModerationQueueParams } from './types'

export const toyModerationKeys = {
  all: ['toy-moderation'] as const,
  queue: (params: ToyModerationQueueParams) => [...toyModerationKeys.all, 'queue', params] as const,
  counts: (filters: ToyModerationFilters) => [...toyModerationKeys.all, 'counts', filters] as const,
  detail: (id: string) => [...toyModerationKeys.all, 'detail', id] as const,
}

export const useToyModerationQueue = (params: ToyModerationQueueParams) =>
  useQuery({
    queryKey: toyModerationKeys.queue(params),
    queryFn: () => toyModerationApi.queue(params),
    placeholderData: keepPreviousData,
  })

export const useToyStatusCounts = (filters: ToyModerationFilters) =>
  useQuery({
    queryKey: toyModerationKeys.counts(filters),
    queryFn: () => toyModerationApi.counts(filters),
    placeholderData: keepPreviousData,
  })

export const useToyModerationDetail = (id: string) =>
  useQuery({
    queryKey: toyModerationKeys.detail(id),
    queryFn: () => toyModerationApi.detail(id),
    enabled: Boolean(id),
  })

interface DecisionCallbacks {
  onSuccess?: () => void
}

// A 409 means the post changed or another Admin decided first: the detail, queue and counts are
// refetched in place (invalidateOnConflict) and the backend message is shown.
export const useApproveToy = ({ onSuccess }: DecisionCallbacks = {}) =>
  useApiMutation({
    mutationFn: ({
      id,
      expectedUpdatedAt,
      safetyChecklist,
    }: {
      id: string
      expectedUpdatedAt: string
      safetyChecklist: SafetyChecklist
    }) => toyModerationApi.approve(id, expectedUpdatedAt, safetyChecklist),
    successMessage: 'Đã duyệt tin đăng.',
    invalidate: [toyModerationKeys.all],
    invalidateOnConflict: true,
    onSuccess,
  })

export const useRejectToy = ({ onSuccess }: DecisionCallbacks = {}) =>
  useApiMutation({
    mutationFn: ({
      id,
      expectedUpdatedAt,
      reason,
    }: {
      id: string
      expectedUpdatedAt: string
      reason: string
    }) => toyModerationApi.reject(id, expectedUpdatedAt, reason),
    successMessage: 'Đã từ chối tin đăng.',
    invalidate: [toyModerationKeys.all],
    invalidateOnConflict: true,
    onSuccess,
  })

// Several posts, one reason. The posts that changed meanwhile come back in `failed`, so the caller
// shows the result itself.
export const useRejectToys = ({ onSuccess }: { onSuccess: (result: BulkRejectResult) => void }) =>
  useApiMutation({
    mutationFn: ({
      items,
      reason,
    }: {
      items: Array<{ id: string; expectedUpdatedAt: string }>
      reason: string
    }) => toyModerationApi.rejectMany(items, reason),
    invalidate: [toyModerationKeys.all],
    onSuccess,
  })
