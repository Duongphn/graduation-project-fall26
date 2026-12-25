export const TOY_CONDITION_LABELS = ['moi', 'tot', 'tray_xuoc', 'hong'] as const;
export type ToyConditionLabel = (typeof TOY_CONDITION_LABELS)[number];

export type ToyImageProblem = 'dark' | 'blurry';

export interface ToyConditionPrediction {
  label: ToyConditionLabel;
  /** 0 đến 1. */
  confidence: number;
  /** Ảnh quá tối hoặc quá mờ để tin kết quả. */
  imageProblem: ToyImageProblem | null;
}

export interface ToyConditionImage {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** Model đoán tình trạng đồ chơi từ một ảnh (condition-service). */
export interface ToyConditionPredictor {
  predict(image: ToyConditionImage): Promise<ToyConditionPrediction>;
}

/** Adapter ném lỗi này khi model không giải mã được ảnh (lỗi của ảnh, không phải của dịch vụ). */
export class UnreadableToyImageError extends Error {
  public constructor() {
    super('The condition model could not read the image.');
    this.name = 'UnreadableToyImageError';
  }
}
