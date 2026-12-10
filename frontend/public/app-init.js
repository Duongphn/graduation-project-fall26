// Chạy trước bundle React (thẻ <script> thường trong index.html). Tệp riêng, không nhúng inline, để
// Content-Security-Policy chỉ cần script-src 'self' (vercel.json).

// Áp dụng theme trước khi React render để tránh nháy màu
try {
  const saved = localStorage.getItem('toyflow-theme')
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches
  if (saved === 'dark' || (!saved && prefersDark)) document.documentElement.classList.add('dark')
} catch {}

// Zod 4 thử new Function('') khi tạo schema object; CSP không có 'unsafe-eval' nên trình duyệt báo vi phạm.
// Đặt cấu hình chung của Zod (globalThis.__zod_globalConfig) trước khi bundle tạo schema nào (src/config/zod.ts).
globalThis.__zod_globalConfig = Object.assign(globalThis.__zod_globalConfig || {}, { jitless: true })
