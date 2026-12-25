import {
  type ToyConditionImage,
  type ToyConditionLabel,
  type ToyConditionPrediction,
  type ToyConditionPredictor,
  type ToyImageProblem,
  UnreadableToyImageError,
} from '../interfaces/toy-condition.ports.js';
import { AppError } from '../utils/app-error.js';

/**
 * Nhãn của model → ô "Tình trạng thực tế" trên form đăng tin (CONDITION_OPTIONS ở frontend).
 * `hong` không có ô tương ứng: form chỉ cảnh báo, người đăng tự kiểm tra và tự chọn.
 */
const LISTING_CONDITION: Record<ToyConditionLabel, string | null> = {
  moi: 'Mới',
  tot: 'Tốt (70–89%)',
  tray_xuoc: 'Cũ nhiều',
  hong: null,
};

export interface ToyConditionSuggestion {
  label: ToyConditionLabel;
  confidence: number;
  /** Giá trị điền vào form; null: người đăng phải tự chọn. */
  suggestedCondition: string | null;
  needsManualCheck: boolean;
  /** Ảnh quá tối hoặc quá mờ: form đề nghị chọn ảnh rõ hơn. */
  imageProblem: ToyImageProblem | null;
}

interface ToyConditionServiceDeps {
  predictor: ToyConditionPredictor;
  settings: { enabled: boolean; confidenceThreshold: number };
}

/** AI chỉ gợi ý tình trạng từ ảnh chính, người đăng tin luôn là người quyết định. */
export class ToyConditionService {
  public constructor(private readonly deps: ToyConditionServiceDeps) {}

  public get isEnabled(): boolean {
    return this.deps.settings.enabled;
  }

  public async suggest(image: ToyConditionImage): Promise<ToyConditionSuggestion> {
    if (!this.isEnabled) throw this.unavailable('CONDITION_AI_DISABLED');
    let prediction: ToyConditionPrediction;
    try {
      prediction = await this.deps.predictor.predict(image);
    } catch (error) {
      if (error instanceof UnreadableToyImageError) {
        throw new AppError(400, 'INVALID_IMAGE_FORMAT', 'Không đọc được ảnh. Vui lòng chọn ảnh khác.');
      }
      console.error('[toy-condition] predict failed:', error instanceof Error ? error.message : error);
      throw this.unavailable('CONDITION_AI_UNAVAILABLE');
    }

    const { label, confidence, imageProblem } = prediction;
    const suggestedCondition =
      imageProblem || confidence < this.deps.settings.confidenceThreshold ? null : LISTING_CONDITION[label];
    return { label, confidence, suggestedCondition, needsManualCheck: suggestedCondition === null, imageProblem };
  }

  private unavailable(code: string): AppError {
    return new AppError(503, code, 'Chưa gợi ý được tình trạng. Vui lòng tự chọn tình trạng đồ chơi.');
  }
}
