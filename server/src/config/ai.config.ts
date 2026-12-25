import { env } from './env.js';

// Trợ lý AI tư vấn đồ chơi (POST /api/v1/ai/toy-advice).
// API key chỉ đọc từ biến môi trường ở server, không bao giờ gửi xuống frontend.

const positiveInteger = (name: string, fallback: number): number => {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
};

/** 0: không giới hạn (null); để trống: mặc định 20 giây (BR-06, MSG48). */
const optionalTimeout = (name: string, fallbackMs: number): number | null => {
  const raw = process.env[name]?.trim();
  if (raw === '0') return null;
  if (!raw) return fallbackMs;
  return positiveInteger(name, fallbackMs);
};

/** 0: không giới hạn (null); để trống: mặc định 15 request/phút như gói miễn phí của Gemini. */
const fraction = (name: string, fallback: number): number => {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} must be a number between 0 and 1.`);
  }
  return value;
};

const requestsPerMinute = (name = 'GEMINI_RPM'): number | null => {
  const raw = process.env[name]?.trim();
  if (raw === '0') return null;
  return positiveInteger(name, 15);
};

/** Request vượt giới hạn mỗi phút xếp hàng chờ tối đa chừng này, quá thì trả kết quả tìm kiếm thường. */
export const GEMINI_QUEUE_MAX_WAIT_MS = 30_000;

/** Cấu hình service dùng; test thay từng phần qua ContainerOverrides.aiAdvisorSettings. */
export interface AiAdvisorSettings {
  enabled: boolean;
  modelName: string;
  /** Thời gian chờ mỗi lần gọi Gemini (ms); null: chờ tới khi Gemini trả lời hoặc báo lỗi. */
  timeoutMs: number | null;
  /** Số request tối đa gửi lên Gemini mỗi phút (cả hệ thống); null: không giới hạn. */
  requestsPerMinute: number | null;
  dailyLimit: number;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface AiDamageAssessmentSettings {
  enabled: boolean;
  modelName: string;
  timeoutMs: number;
  requestsPerMinute: number | null;
  confidenceThreshold: number;
  maxImageBytes: number;
  maxTotalBytes: number;
  maxAttemptsPerOrder: number;
  promptVersion: string;
}

/** Gợi ý tình trạng đồ chơi từ ảnh chính khi đăng tin (POST /api/v1/ai/toy-condition). */
export interface ToyConditionSettings {
  enabled: boolean;
  serviceUrl: string;
  timeoutMs: number;
  /** Dưới ngưỡng này thì không gợi ý, người đăng tự chọn. */
  confidenceThreshold: number;
}

const advisor: AiAdvisorSettings = Object.freeze({
  // Chỉ bật khi AI_ADVISOR_ENABLED=true, và không bao giờ khi chạy test (test bật qua override).
  enabled: env.nodeEnv !== 'test' && process.env.AI_ADVISOR_ENABLED === 'true',
  modelName: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  timeoutMs: optionalTimeout('GEMINI_TIMEOUT_MS', 20_000),
  requestsPerMinute: requestsPerMinute('GEMINI_RPM'),
  dailyLimit: positiveInteger('AI_ADVISOR_DAILY_LIMIT', 20),
});

const damageAssessment: AiDamageAssessmentSettings = Object.freeze({
  enabled: env.nodeEnv !== 'test' && process.env.AI_DAMAGE_ASSESSMENT_ENABLED === 'true',
  modelName: process.env.GEMINI_DAMAGE_MODEL?.trim() || advisor.modelName,
  timeoutMs: positiveInteger('GEMINI_DAMAGE_TIMEOUT_MS', 20_000),
  requestsPerMinute: requestsPerMinute('GEMINI_DAMAGE_RPM'),
  confidenceThreshold: fraction('AI_DAMAGE_CONFIDENCE_THRESHOLD', 0.8),
  maxImageBytes: positiveInteger('AI_DAMAGE_MAX_IMAGE_BYTES', 10 * 1024 * 1024),
  maxTotalBytes: positiveInteger('AI_DAMAGE_MAX_TOTAL_BYTES', 40 * 1024 * 1024),
  maxAttemptsPerOrder: positiveInteger('AI_DAMAGE_MAX_ATTEMPTS', 3),
  promptVersion: process.env.AI_DAMAGE_PROMPT_VERSION?.trim() || 'v6',
});

const conditionServiceUrl = process.env.CONDITION_SERVICE_URL?.trim() ?? '';
const toyCondition: ToyConditionSettings = Object.freeze({
  enabled:
    env.nodeEnv !== 'test' && process.env.AI_CONDITION_ENABLED === 'true' && conditionServiceUrl !== '',
  serviceUrl: conditionServiceUrl,
  timeoutMs: positiveInteger('CONDITION_SERVICE_TIMEOUT_MS', 15_000),
  confidenceThreshold: fraction('AI_CONDITION_CONFIDENCE_THRESHOLD', 0.6),
});

export const aiConfig = Object.freeze({
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
  damageAssessmentApiKey:
    process.env.GEMINI_DAMAGE_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || '',
  advisor,
  damageAssessment,
  conditionServiceApiKey: process.env.CONDITION_SERVICE_API_KEY?.trim() ?? '',
  toyCondition,
});
