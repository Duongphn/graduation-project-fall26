import type {
  DamageAssessmentAiRequest,
  DamageAssessmentAiResult,
} from '../types/damage-assessment.types.js';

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
