export const DAMAGE_ASSESSMENTS = [
  'NO_VISIBLE_DAMAGE',
  'POSSIBLE_DAMAGE',
  'INSUFFICIENT_EVIDENCE',
] as const;
export type DamageAssessment = (typeof DAMAGE_ASSESSMENTS)[number];

export const DAMAGE_CATEGORIES = [
  'CRACK',
  'BROKEN',
  'SCRATCH',
  'DENT',
  'STAIN',
  'MISSING_PART',
  'DEFORMATION',
  'OTHER',
] as const;
export type DamageCategory = (typeof DAMAGE_CATEGORIES)[number];

export const DAMAGE_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type DamageSeverity = (typeof DAMAGE_SEVERITIES)[number];

export interface DamageFinding {
  category: DamageCategory;
  severity: DamageSeverity;
  description: string;
  deliveryPhotoIndexes: number[];
  returnPhotoIndexes: number[];
}

export interface DamageAssessmentAiImage {
  data: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  label: string;
}

export interface DamageAssessmentAiRequest {
  deliveryPhotos: DamageAssessmentAiImage[];
  receiptPhotos: DamageAssessmentAiImage[];
  returnPhotos: DamageAssessmentAiImage[];
}

export interface DamageAssessmentAiResult {
  analysisPossible: boolean;
  sameToy: boolean;
  comparableViews: boolean;
  confidence: number;
  assessment: DamageAssessment;
  summary: string;
  findings: DamageFinding[];
  usage: { input: number; output: number; thoughts: number };
}

export type DamageAssessmentManualReason =
  | 'FEATURE_DISABLED'
  | 'MISSING_PHOTOS'
  | 'IMAGE_DOWNLOAD_FAILED'
  | 'LOW_CONFIDENCE'
  | 'POOR_IMAGE_QUALITY'
  | 'NOT_SAME_TOY'
  | 'NOT_COMPARABLE'
  | 'GEMINI_ERROR'
  | 'INVALID_RESPONSE';

export type DamageAssessmentDto =
  | {
      status: 'COMPLETED';
      assessment: Exclude<DamageAssessment, 'INSUFFICIENT_EVIDENCE'>;
      confidence: number;
      summary: string;
      findings: DamageFinding[];
      disclaimer: string;
      cached: boolean;
    }
  | {
      status: 'NEEDS_MANUAL_REVIEW';
      message: 'cần kiểm tra bằng mắt';
      reason?: DamageAssessmentManualReason;
      confidence?: number;
      threshold?: number;
      attempts?: number;
      maxAttempts?: number;
      attemptsExhausted?: boolean;
      cached: boolean;
    };
