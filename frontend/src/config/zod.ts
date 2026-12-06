import { z } from 'zod'

// Zod 4 thử `new Function('')` để tăng tốc kiểm tra object; Content-Security-Policy của web (vercel.json, không có
// 'unsafe-eval') chặn việc đó và trình duyệt báo vi phạm CSP. Bản build đặt cờ này sớm hơn trong public/app-init.js
// (trước khi bundle tạo schema); dòng dưới giữ cùng cấu hình khi chạy dev/test. Tốc độ không đổi đáng kể.
z.config({ jitless: true })
