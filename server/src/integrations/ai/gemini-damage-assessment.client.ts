import { type GenerateContentParameters, GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import {
  type DamageAssessmentAi,
  InvalidDamageAssessmentResponseError,
} from '../../interfaces/damage-assessment.ports.js';
import {
  DAMAGE_ASSESSMENTS,
  DAMAGE_CATEGORIES,
  DAMAGE_SEVERITIES,
  type DamageAssessmentAiRequest,
  type DamageAssessmentAiResult,
  type DamageFinding,
} from '../../types/damage-assessment.types.js';
import {
  DAMAGE_ASSESSMENT_PROMPT,
  DAMAGE_ASSESSMENT_SCHEMA,
  DAMAGE_ASSESSMENT_SYSTEM_INSTRUCTION,
} from '../../services/damage-assessment.prompts.js';
import type { RequestLimiter } from './request-limiter.js';

interface GeminiResponseLike {
  text?: string | undefined;
  usageMetadata?: {
    promptTokenCount?: number | undefined;
    candidatesTokenCount?: number | undefined;
    thoughtsTokenCount?: number | undefined;
  } | undefined;
}

export interface DamageGeminiModels {
  generateContent(params: GenerateContentParameters): Promise<GeminiResponseLike>;
}

export interface GeminiDamageAssessmentClientOptions {
  apiKey: string;
  modelName: string;
  timeoutMs: number;
  limiter?: RequestLimiter | null;
  models?: DamageGeminiModels;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isIntegerArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => Number.isInteger(item) && item >= 1);

function parseFinding(value: unknown): DamageFinding {
  if (!isRecord(value)) throw new InvalidDamageAssessmentResponseError('Damage finding không phải object.');
  const { category, severity, description, deliveryPhotoIndexes, returnPhotoIndexes } = value;
  if (typeof category !== 'string' || !(DAMAGE_CATEGORIES as readonly string[]).includes(category)) {
    throw new InvalidDamageAssessmentResponseError('Damage finding category không hợp lệ.');
  }
  if (typeof severity !== 'string' || !(DAMAGE_SEVERITIES as readonly string[]).includes(severity)) {
    throw new InvalidDamageAssessmentResponseError('Damage finding severity không hợp lệ.');
  }
  if (typeof description !== 'string' || !description.trim() || description.length > 300) {
    throw new InvalidDamageAssessmentResponseError('Damage finding description không hợp lệ.');
  }
  if (!isIntegerArray(deliveryPhotoIndexes) || !isIntegerArray(returnPhotoIndexes)) {
    throw new InvalidDamageAssessmentResponseError('Damage finding photo indexes không hợp lệ.');
  }
  return {
    category: category as DamageFinding['category'],
    severity: severity as DamageFinding['severity'],
    description: description.trim(),
    deliveryPhotoIndexes,
    returnPhotoIndexes,
  };
}

function parseResult(text: string): Omit<DamageAssessmentAiResult, 'usage'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidDamageAssessmentResponseError('Gemini trả về JSON không hợp lệ.');
  }
  if (!isRecord(parsed)) throw new InvalidDamageAssessmentResponseError('Gemini trả về JSON không phải object.');
  const { analysisPossible, sameToy, comparableViews, confidence, assessment, summary, findings } = parsed;
  if (typeof analysisPossible !== 'boolean' || typeof sameToy !== 'boolean' || typeof comparableViews !== 'boolean') {
    throw new InvalidDamageAssessmentResponseError('Gemini trả về cờ đánh giá không hợp lệ.');
  }
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new InvalidDamageAssessmentResponseError('Gemini trả về confidence không hợp lệ.');
  }
  if (typeof assessment !== 'string' || !(DAMAGE_ASSESSMENTS as readonly string[]).includes(assessment)) {
    throw new InvalidDamageAssessmentResponseError('Gemini trả về assessment không hợp lệ.');
  }
  if (typeof summary !== 'string' || summary.length > 500 || !Array.isArray(findings) || findings.length > 10) {
    throw new InvalidDamageAssessmentResponseError('Gemini trả về summary/findings không hợp lệ.');
  }
  const result = {
    analysisPossible,
    sameToy,
    comparableViews,
    confidence,
    assessment: assessment as DamageAssessmentAiResult['assessment'],
    summary: summary.trim(),
    findings: findings.map(parseFinding),
  };
  if (result.assessment === 'NO_VISIBLE_DAMAGE' && result.findings.length > 0) {
    throw new InvalidDamageAssessmentResponseError('NO_VISIBLE_DAMAGE không được có findings.');
  }
  if (result.assessment === 'POSSIBLE_DAMAGE' && result.findings.length === 0) {
    throw new InvalidDamageAssessmentResponseError('POSSIBLE_DAMAGE phải có ít nhất một finding.');
  }
  return result;
}

const MAX_TRANSIENT_ATTEMPTS = 5;
const TRANSIENT_BACKOFF_MS = [600, 1_100, 1_800, 2_400] as const;
const ATTEMPT_STALL_TIMEOUT_MS = 8_500;
const MIN_RETRY_HEADROOM_MS = 2_500;
const TRANSIENT_ERROR_RE =
  /\b(429|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|ECONNRESET|ETIMEDOUT|fetch failed|socket hang up/i;

class AttemptStallError extends Error {
  public constructor(ms: number) {
    super(`Gemini attempt stalled after ${ms} ms.`);
  }
}

function isTransientGeminiError(error: unknown): boolean {
  if (error instanceof InvalidDamageAssessmentResponseError) return false;
  if (error instanceof AttemptStallError) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/PerDay|GenerateRequestsPerDay/i.test(message)) return false;
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (status === 429 || status === 502 || status === 503 || status === 504) return true;
  }
  return TRANSIENT_ERROR_RE.test(message);
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class GeminiDamageAssessmentClient implements DamageAssessmentAi {
  private models: DamageGeminiModels | null;

  public constructor(private readonly options: GeminiDamageAssessmentClientOptions) {
    this.models = options.models ?? null;
  }

  public get modelName(): string {
    return this.options.modelName;
  }

  public async compareImages(request: DamageAssessmentAiRequest): Promise<DamageAssessmentAiResult> {
    await this.options.limiter?.acquire();
    const parts: Part[] = [{ text: DAMAGE_ASSESSMENT_PROMPT }];
    const add = (label: string, photos: DamageAssessmentAiRequest['deliveryPhotos']) => {
      photos.forEach((photo, index) => {
        parts.push({ text: `${label} #${index + 1}: ${photo.label}` });
        parts.push({ inlineData: { data: photo.data, mimeType: photo.mimeType } });
      });
    };
    add('ẢNH GIAO', request.deliveryPhotos);
    add('ẢNH NGƯỜI THUÊ NHẬN', request.receiptPhotos);
    add('ẢNH TRẢ', request.returnPhotos);

    const controller = new AbortController();
    const deadline = Date.now() + this.options.timeoutMs;
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    const timeoutError = new Error(`Gemini không phản hồi sau ${this.options.timeoutMs} ms.`);
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(timeoutError);
      }, this.options.timeoutMs);
    });
    // Prevent unhandled rejection if timeout fires right after a non-timeout error settles
    timeout.catch(() => undefined);

    const runWithTransientRetry = async (): Promise<DamageAssessmentAiResult> => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= MAX_TRANSIENT_ATTEMPTS; attempt += 1) {
        const attemptController = new AbortController();
        const forwardAbort = () => attemptController.abort();
        if (controller.signal.aborted) {
          attemptController.abort();
        } else {
          controller.signal.addEventListener('abort', forwardAbort, { once: true });
        }
        let attemptTimer: NodeJS.Timeout | undefined;
        try {
          const remainingBeforeAttempt = deadline - Date.now();
          const useStallGuard =
            attempt < MAX_TRANSIENT_ATTEMPTS &&
            remainingBeforeAttempt > ATTEMPT_STALL_TIMEOUT_MS + MIN_RETRY_HEADROOM_MS;

          const call = this.getModels().generateContent({
            model: this.options.modelName,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: DAMAGE_ASSESSMENT_SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              responseJsonSchema: DAMAGE_ASSESSMENT_SCHEMA,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: 700,
              abortSignal: attemptController.signal,
            },
          });

          const response = useStallGuard
            ? await Promise.race([
                call,
                new Promise<never>((_resolve, reject) => {
                  attemptTimer = setTimeout(() => {
                    attemptController.abort();
                    reject(new AttemptStallError(ATTEMPT_STALL_TIMEOUT_MS));
                  }, ATTEMPT_STALL_TIMEOUT_MS);
                }),
              ])
            : await call;

          const parsed = parseResult(response.text ?? '');
          return {
            ...parsed,
            usage: {
              input: response.usageMetadata?.promptTokenCount ?? 0,
              output: response.usageMetadata?.candidatesTokenCount ?? 0,
              thoughts: response.usageMetadata?.thoughtsTokenCount ?? 0,
            },
          };
        } catch (error) {
          lastError = error;
          if (timedOut || controller.signal.aborted || attempt >= MAX_TRANSIENT_ATTEMPTS || !isTransientGeminiError(error)) {
            throw error;
          }
          const backoffMs = error instanceof AttemptStallError ? 250 : (TRANSIENT_BACKOFF_MS[attempt - 1] ?? 1_000);
          const remainingMs = deadline - Date.now();
          if (remainingMs <= backoffMs + MIN_RETRY_HEADROOM_MS) {
            throw error;
          }
          await sleepAbortable(backoffMs, controller.signal);
        } finally {
          clearTimeout(attemptTimer);
          controller.signal.removeEventListener('abort', forwardAbort);
        }
      }
      throw lastError instanceof Error ? lastError : new Error('Gemini damage assessment failed.');
    };

    try {
      return await Promise.race([runWithTransientRetry(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private getModels(): DamageGeminiModels {
    if (this.models) return this.models;
    if (!this.options.apiKey) throw new Error('GEMINI_API_KEY chưa được cấu hình.');
    this.models = new GoogleGenAI({
      apiKey: this.options.apiKey,
      httpOptions: { retryOptions: { attempts: 1 } },
    }).models;
    return this.models;
  }
}
