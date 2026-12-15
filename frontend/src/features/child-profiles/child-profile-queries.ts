import { queryOptions } from '@tanstack/react-query'
import { fetchChildProfiles } from './child-profile-api'

export const childProfilesQuery = queryOptions({
  queryKey: ['child-profiles'] as const,
  queryFn: fetchChildProfiles,
  staleTime: 5 * 60_000,
})
