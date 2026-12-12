import type {
  AdvisorCategory,
  AdvisorLogEntry,
  AdvisorToyQuery,
  AdvisorToyRecord,
} from '../types/ai-advisor.types.js';

export interface LlmUsage {
  input: number;
  output: number;
  thoughts: number;
}

export interface LlmJsonRequest {
  /** Cố định giữa các lần gọi cùng loại (tối ưu token, mục 8.3). */
  systemInstruction: string;
  prompt: string;
  responseJsonSchema: Record<string, unknown>;
  /** Trần cho TỔNG token suy nghĩ + token trả lời (mục 8.6). */
  maxOutputTokens: number;
  /** Mức suy nghĩ; mặc định 'low'. 'minimal' dùng khi thử lại sau phản hồi rỗng hoặc bị cắt. */
  thinking?: 'low' | 'minimal';
  /** Quỹ thời gian còn lại (ms) cho cả lượt hỏi; client lấy min với timeout cấu hình. */
  timeoutMs?: number | null;
}

export interface LlmJsonResult {
  /** Văn bản JSON thô; service tự parse và kiểm tra lại. */
  text: string;
  usage: LlmUsage;
  /** Lý do dừng của Gemini (STOP, MAX_TOKENS, SAFETY...), nếu có. */
  finishReason?: string | undefined;
  /** Gemini chặn câu hỏi ngay từ đầu (promptFeedback.blockReason), nếu có. */
  blockReason?: string | undefined;
}

/** Mô hình ngôn ngữ trả JSON theo schema: Gemini ở production, bản giả trong test. */
export interface AdvisorLlm {
  readonly modelName: string;
  /** Ném lỗi khi lỗi mạng, hết thời gian chờ hoặc chưa cấu hình key. */
  generateJson(request: LlmJsonRequest): Promise<LlmJsonResult>;
}

export interface AdvisorCatalogPort {
  listActiveCategories(): Promise<AdvisorCategory[]>;
  /** Tin đã duyệt, chưa bán, không phải của người hỏi; mới nhất trước. */
  findActive(criteria: AdvisorToyQuery): Promise<AdvisorToyRecord[]>;
  /** True nếu câu hỏi nhắc đích danh một đồ chơi hiện không còn khả dụng (chờ duyệt, ẩn, đã bán, đang thuê, chủ bị khoá). */
  hasUnavailableNamedToy?(message: string): Promise<boolean>;
}

export interface AdvisorUsageLogPort {
  /** Số lượt hỏi đã tính vào giới hạn (không tính FAQ) của người dùng kể từ `since`. */
  countSince(userId: string, since: Date): Promise<number>;
  record(entry: AdvisorLogEntry): Promise<void>;
}
