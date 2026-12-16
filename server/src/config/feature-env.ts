import { env } from './env.js';

// Settings of the admin / donation features that develop's env.ts does not carry.

const positiveNumber = (name: string, fallback: number): number => {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number.`);
  }
  return value;
};

const isProduction = env.nodeEnv === 'production';

export const featureEnv = Object.freeze({
  // Swagger UI at /api/v1/docs. On by default outside production, never in production.
  docsEnabled:
    !isProduction &&
    (process.env.API_DOCS_ENABLED ? process.env.API_DOCS_ENABLED === 'true' : true),
  // Background jobs started by server.ts (never when NODE_ENV=test).
  jobs: {
    donationExpiry: {
      enabled: env.nodeEnv !== 'test' && process.env.DONATION_EXPIRY_JOB_ENABLED !== 'false',
      intervalMinutes: positiveNumber('DONATION_EXPIRY_JOB_INTERVAL_MINUTES', 5),
    },
    orderTimers: {
      enabled:
        env.nodeEnv !== 'test' &&
        process.env.ORDER_TIMERS_JOB_ENABLED !== 'false' &&
        process.env.RENTAL_SCHEDULER_ENABLED !== 'false',
      intervalMinutes: positiveNumber('ORDER_TIMERS_JOB_INTERVAL_MINUTES', 1),
    },
    // Checks PayOS top-ups still pending after their link expired: credited if paid, else failed (UC17).
    paymentExpiry: {
      enabled: env.nodeEnv !== 'test' && process.env.PAYMENT_EXPIRY_JOB_ENABLED !== 'false',
      intervalMinutes: positiveNumber('PAYMENT_EXPIRY_JOB_INTERVAL_MINUTES', 5),
    },
    // Cancels + refunds purchase orders not shipped in 48h, completes ones not confirmed in 7 days (UC12/13).
    purchaseOrderTimer: {
      enabled: env.nodeEnv !== 'test' && process.env.PURCHASE_ORDER_TIMER_JOB_ENABLED !== 'false',
      intervalMinutes: positiveNumber('PURCHASE_ORDER_TIMER_JOB_INTERVAL_MINUTES', 5),
    },
    accountUnlock: {
      enabled: env.nodeEnv !== 'test' && process.env.ACCOUNT_UNLOCK_JOB_ENABLED !== 'false',
      intervalMinutes: positiveNumber('ACCOUNT_UNLOCK_JOB_INTERVAL_MINUTES', 15),
    },
    // UC38: nhắc đồ chơi trong Toy box đã chật tuổi với mọi hồ sơ trẻ.
    toyBoxReminder: {
      enabled: env.nodeEnv !== 'test' && process.env.TOY_BOX_REMINDER_JOB_ENABLED !== 'false',
      intervalMinutes: positiveNumber('TOY_BOX_REMINDER_JOB_INTERVAL_MINUTES', 360),
    },
    // Tự gọi /api/v1/health để Render gói free không cho server ngủ (phải dưới 15 phút).
    keepAwake: {
      enabled: isProduction && process.env.KEEP_AWAKE_JOB_ENABLED !== 'false',
      url: process.env.KEEP_AWAKE_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() || '',
      intervalMinutes: positiveNumber('KEEP_AWAKE_JOB_INTERVAL_MINUTES', 10),
    },
  },
});
