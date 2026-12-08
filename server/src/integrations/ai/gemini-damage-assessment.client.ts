import { type GenerateContentParameters, GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import type { DamageAssessmentAi } from '../../interfaces/damage-assessment.ports.js';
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

export class InvalidDamageAssessmentResponseError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'InvalidDamageAssessmentResponseError';
  }
}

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
    let timer: NodeJS.Timeout | undefined;
    const call = this.getModels().generateContent({
      model: this.options.modelName,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: DAMAGE_ASSESSMENT_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseJsonSchema: DAMAGE_ASSESSMENT_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 1_200,
        abortSignal: controller.signal,
      },
    });
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`Gemini không phản hồi sau ${this.options.timeoutMs} ms.`));
      }, this.options.timeoutMs);
    });
    try {
      const response = await Promise.race([call, timeout]);
      const parsed = parseResult(response.text ?? '');
      return {
        ...parsed,
        usage: {
          input: response.usageMetadata?.promptTokenCount ?? 0,
          output: response.usageMetadata?.candidatesTokenCount ?? 0,
          thoughts: response.usageMetadata?.thoughtsTokenCount ?? 0,
        },
      };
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
