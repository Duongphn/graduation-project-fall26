import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * Header bảo mật (CSP, X-Frame-Options…) khai báo một lần trong vercel.json; `vite preview` dùng lại để thử bản
 * build với đúng header như trên Vercel. Không áp cho `vite dev` (HMR cần script inline).
 */
const vercelHeaders = (): Record<string, string> => {
  const config = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    headers?: { source: string; headers: { key: string; value: string }[] }[]
  }
  const all = config.headers?.find((rule) => rule.source === '/(.*)')?.headers ?? []
  return Object.fromEntries(all.map(({ key, value }) => [key, value]))
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Chuyển tiếp /api sang backend khi dev để tránh lỗi CORS
    proxy: {
      '/api': 'http://localhost:3000',
      // Socket.IO (thông báo realtime): cùng backend, cần chuyển tiếp cả WebSocket
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
  preview: {
    headers: vercelHeaders(),
  },
})
