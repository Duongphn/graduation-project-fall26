import { createHash } from 'node:crypto';
import mongoose, { type Model } from 'mongoose';
import type { DamageAssessmentAi, DamageImageLoader } from '../interfaces/damage-assessment.ports.js';
import {
  AiDamageAssessment,
  type IAiDamageAssessment,
} from '../models/ai-damage-assessment.model.js';
import { RentalOrder, type IRentalOrder } from '../models/rental-order.model.js';
import type { RequestActor } from '../types/request-actor.js';
import type {
  DamageAssessmentDto,
  DamageAssessmentManualReason,
} from '../types/damage-assessment.types.js';
import { AppError } from '../utils/app-error.js';
import { DAMAGE_ASSESSMENT_PROMPT_VERSION } from './damage-assessment.prompts.js';

const MANUAL_MESSAGE = 'cần kiểm tra bằng mắt' as const;
const DISCLAIMER = 'Kết quả AI chỉ mang tính gợi ý. Hãy kiểm tra đồ chơi trực tiếp trước khi quyết toán.';

export interface DamageAssessmentSettings {
  enabled: boolean;
  confidenceThreshold: number;
  maxTotalBytes: number;
  promptVersion: string;
}

export interface RentalDamageAssessmentServiceDeps {
  ai: DamageAssessmentAi;
  imageLoader: DamageImageLoader;
  settings: DamageAssessmentSettings;
  rentalOrderModel?: Model<IRentalOrder>;
  assessmentModel?: Model<IAiDamageAssessment>;
  now?: () => Date;
}

export class RentalDamageAssessmentService {
  private readonly rentalOrderModel: Model<IRentalOrder>;
  private readonly assessmentModel: Model<IAiDamageAssessment>;

  public constructor(private readonly deps: RentalDamageAssessmentServiceDeps) {
    this.rentalOrderModel = deps.rentalOrderModel ?? RentalOrder;
    this.assessmentModel = deps.assessmentModel ?? AiDamageAssessment;
  }

  public async assess(actor: RequestActor, orderId: string): Promise<DamageAssessmentDto> {
    if (!mongoose.Types.ObjectId.isValid(orderId)) throw this.notFound();
    const order = await this.rentalOrderModel.findById(orderId).lean();
    if (!order) throw this.notFound();
    const isOwner = order.ownerId.toString() === actor.userId;
    const isAdmin = actor.actorType === 'ADMIN';
    if (!isOwner && !isAdmin) throw this.notFound();
    if (order.status !== 'RETURNING') {
      throw new AppError(409, 'INVALID_RENTAL_TRANSITION', 'Chỉ đối chiếu AI khi đơn đang chờ chủ đồ kiểm tra.');
    }

    const delivery = order.handover?.ownerPhotos ?? [];
    const receipt = order.handover?.renterPhotos ?? [];
    const returned = order.returnInfo?.photos ?? [];
    const inputHash = this.inputHash(orderId, delivery, receipt, returned);
    const cached = await this.assessmentModel.findOne({ orderId: order._id, inputHash }).lean();
    if (cached) return this.toDto(cached, true);

    if (!this.deps.settings.enabled) {
      return this.persistManual(order, actor, inputHash, 'FEATURE_DISABLED', 0, { input: 0, output: 0, thoughts: 0 });
    }
    if (delivery.length === 0 || returned.length === 0) {
      return this.persistManual(order, actor, inputHash, 'MISSING_PHOTOS', 0, { input: 0, output: 0, thoughts: 0 });
    }

    const started = Date.now();
    try {
      const total = { bytes: 0 };
      const loadGroup = async (photos: typeof delivery, label: string) =>
        Promise.all(
          photos.map(async (photo, index) => {
            const loaded = await this.deps.imageLoader.load(photo.url);
            total.bytes += loaded.byteLength;
            if (total.bytes > this.deps.settings.maxTotalBytes) throw new Error('Tổng dung lượng ảnh vượt giới hạn.');
            return { ...loaded, label: `${label} ${index + 1}` };
          }),
        );
      const [deliveryPhotos, receiptPhotos, returnPhotos] = await Promise.all([
        loadGroup(delivery, 'Ảnh giao'),
        loadGroup(receipt, 'Ảnh người thuê nhận'),
        loadGroup(returned, 'Ảnh trả'),
      ]);
      const result = await this.deps.ai.compareImages({ deliveryPhotos, receiptPhotos, returnPhotos });
      const latencyMs = Date.now() - started;
      const reason = this.manualReason(result);
      if (reason) return this.persistManual(order, actor, inputHash, reason, latencyMs, result.usage);

      const document = await this.saveOnce({
        orderId: order._id,
        requestedBy: new mongoose.Types.ObjectId(actor.userId),
        status: 'COMPLETED',
        assessment: result.assessment,
        confidence: result.confidence,
        summary: result.summary,
        findings: result.findings,
        modelName: this.deps.ai.modelName,
        promptVersion: this.deps.settings.promptVersion,
        threshold: this.deps.settings.confidenceThreshold,
        inputHash,
        deliveryPhotoCount: delivery.length,
        receiptPhotoCount: receipt.length,
        returnPhotoCount: returned.length,
        tokenUsage: result.usage,
        latencyMs,
        createdAt: this.deps.now?.() ?? new Date(),
      });
      return this.toDto(document, false);
    } catch (error) {
      console.warn('[ai-damage-assessment] chuyển sang kiểm tra bằng mắt:', error instanceof Error ? error.message : String(error));
      return this.persistManual(
        order,
        actor,
        inputHash,
        'GEMINI_ERROR',
        Date.now() - started,
        { input: 0, output: 0, thoughts: 0 },
      );
    }
  }

  private manualReason(result: Awaited<ReturnType<DamageAssessmentAi['compareImages']>>): DamageAssessmentManualReason | null {
    if (!result.analysisPossible || result.assessment === 'INSUFFICIENT_EVIDENCE') return 'POOR_IMAGE_QUALITY';
    if (!result.sameToy) return 'NOT_SAME_TOY';
    if (!result.comparableViews) return 'NOT_COMPARABLE';
    if (result.confidence < this.deps.settings.confidenceThreshold) return 'LOW_CONFIDENCE';
    return null;
  }

  private async persistManual(
    order: IRentalOrder,
    actor: RequestActor,
    inputHash: string,
    reason: DamageAssessmentManualReason,
    latencyMs: number,
    tokenUsage: { input: number; output: number; thoughts: number },
  ): Promise<DamageAssessmentDto> {
    const document = await this.saveOnce({
      orderId: order._id,
      requestedBy: new mongoose.Types.ObjectId(actor.userId),
      status: 'NEEDS_MANUAL_REVIEW',
      findings: [],
      manualReviewReason: reason,
      modelName: this.deps.ai.modelName,
      promptVersion: this.deps.settings.promptVersion,
      threshold: this.deps.settings.confidenceThreshold,
      inputHash,
      deliveryPhotoCount: order.handover?.ownerPhotos.length ?? 0,
      receiptPhotoCount: order.handover?.renterPhotos.length ?? 0,
      returnPhotoCount: order.returnInfo?.photos.length ?? 0,
      tokenUsage,
      latencyMs,
      createdAt: this.deps.now?.() ?? new Date(),
    });
    return this.toDto(document, false);
  }

  private async saveOnce(data: IAiDamageAssessment): Promise<IAiDamageAssessment> {
    try {
      return (await this.assessmentModel.create(data)).toObject();
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const cached = await this.assessmentModel.findOne({ orderId: data.orderId, inputHash: data.inputHash }).lean();
      if (!cached) throw error;
      return cached;
    }
  }

  private toDto(document: IAiDamageAssessment, cached: boolean): DamageAssessmentDto {
    const assessment = document.assessment;
    if (document.status !== 'COMPLETED' || !assessment || assessment === 'INSUFFICIENT_EVIDENCE') {
      return { status: 'NEEDS_MANUAL_REVIEW', message: MANUAL_MESSAGE, cached };
    }
    return {
      status: 'COMPLETED',
      assessment,
      confidence: document.confidence ?? 0,
      summary: document.summary ?? '',
      findings: document.findings ?? [],
      disclaimer: DISCLAIMER,
      cached,
    };
  }

  private inputHash(orderId: string, ...groups: Array<Array<{ publicId: string }>>): string {
    return createHash('sha256')
      .update(JSON.stringify({
        orderId,
        photos: groups.map((group) => group.map((photo) => photo.publicId)),
        model: this.deps.ai.modelName,
        promptVersion: this.deps.settings.promptVersion || DAMAGE_ASSESSMENT_PROMPT_VERSION,
      }))
      .digest('hex');
  }

  private notFound() {
    return new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
  }
}
