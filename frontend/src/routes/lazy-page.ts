import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router-dom'

// Lazy-loads one page component by its export name, so each feature is its own chunk:
// { path: 'categories', ...lazyPage(() => import('../features/categories/pages/CategoriesPage'), 'CategoriesPage') }
export const lazyPage = <TModule extends Record<string, unknown>>(
  importer: () => Promise<TModule>,
  exportName: keyof TModule & string,
): Pick<RouteObject, 'lazy'> => ({
  lazy: async () => {
    const mod = await importer()
    // Chunk của bản cũ đã bị xoá sau deploy: để lỗi đi tới AppRouteError (route gốc), nơi tải lại trang
    // khi URL đã là trang vừa bấm, nên sau khi tải lại người dùng vào thẳng trang đó.
    if (!mod) throw new TypeError('Failed to fetch dynamically imported module')
    return { Component: mod[exportName] as ComponentType }
  },
})
