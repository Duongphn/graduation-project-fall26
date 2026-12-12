import type {
  DamageAssessmentAiRequest,
  DamageAssessmentAiResult,
} from '../types/damage-assessment.types.js';

/**
 * The AI adapter throws this when the model's answer does not match the expected shape. The service
 * records it as INVALID_RESPONSE instead of a generic GEMINI_ERROR; it lives with the port so the
 * service does not import the adapter.
 */
export class InvalidDamageAssessmentResponseError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'InvalidDamageAssessmentResponseError';
  }
}

export interface DamageAssessmentAi {
  readonly modelName: string;
  compareImages(request: DamageAssessmentAiRequest): Promise<DamageAssessmentAiResult>;
}

export interface DamageImageLoader {
  load(url: string): Promise<{
    data: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    byteLength: number;
  }>;
}
