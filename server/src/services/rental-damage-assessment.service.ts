import { createHash } from 'node:crypto';
import mongoose, { type Model } from 'mongoose';
import {
  type DamageAssessmentAi,
  type DamageImageLoader,
  InvalidDamageAssessmentResponseError,
} from '../interfaces/damage-assessment.ports.js';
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
const TRANSIENT_MANUAL_REASONS = new Set<DamageAssessmentManualReason>([
  'FEATURE_DISABLED',
  'IMAGE_DOWNLOAD_FAILED',
  'GEMINI_ERROR',
  'INVALID_RESPONSE',
]);

/** Lý do mà AI đã trả lời kèm độ tin cậy: người xem thấy độ tin cậy và ngưỡng (DEF-ST-98). */
const AI_ANSWERED_MANUAL_REASONS = new Set<DamageAssessmentManualReason>([
  'LOW_CONFIDENCE',
  'POOR_IMAGE_QUALITY',
  'NOT_SAME_TOY',
  'NOT_COMPARABLE',
]);

export interface DamageAssessmentSettings {
  enabled: boolean;
  confidenceThreshold: number;
  maxTotalBytes: number;
  maxAttemptsPerOrder?: number;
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

  public async getLatest(actor: RequestActor, orderId: string): Promise<DamageAssessmentDto | null> {
    if (!mongoose.Types.ObjectId.isValid(orderId)) throw this.notFound();
    const order = await this.rentalOrderModel.findById(orderId).lean();
    if (!order) throw this.notFound();
    const isOwner = order.ownerId.toString() === actor.userId;
    const isAdmin = actor.actorType === 'ADMIN';
    if (!isOwner && !isAdmin) throw this.notFound();

    const delivery = order.handover?.ownerPhotos ?? [];
    const receipt = order.handover?.renterPhotos ?? [];
    const returned = order.returnInfo?.photos ?? [];
    const inputHash = this.inputHash(orderId, delivery, receipt, returned);
    const cached = await this.assessmentModel.findOne({ orderId: order._id, inputHash }).lean();
    return cached ? this.toDto(cached, true) : null;
  }

  public async assess(actor: RequestActor, orderId: string): Promise<DamageAssessmentDto> {
    if (!mongoose.Types.ObjectId.isValid(orderId)) throw this.notFound();
    const order = await this.rentalOrderModel.findById(orderId).lean();
    if (!order) throw this.notFound();
    const isOwner = order.ownerId.toString() === actor.userId;
    const isAdmin = actor.actorType === 'ADMIN';
    if (!isOwner && !isAdmin) throw this.notFound();
    const allowedStatuses = isAdmin ? ['RETURNING', 'DISPUTING'] : ['RETURNING'];
    if (!allowedStatuses.includes(order.status)) {
      throw new AppError(409, 'INVALID_RENTAL_TRANSITION', 'Chỉ đối chiếu AI khi đơn đang chờ chủ đồ kiểm tra.');
    }

    const delivery = order.handover?.ownerPhotos ?? [];
    const receipt = order.handover?.renterPhotos ?? [];
    const returned = order.returnInfo?.photos ?? [];
    const inputHash = this.inputHash(orderId, delivery, receipt, returned);
    const cached = await this.assessmentModel.findOne({ orderId: order._id, inputHash }).lean();
    if (cached && (!this.isTransientManual(cached) || (cached.attempts ?? 1) >= this.maxAttempts())) {
      return this.toDto(cached, true);
    }
    const replaceExisting = Boolean(cached);
    const nextAttempts = (cached?.attempts ?? 0) + 1;

    if (!this.deps.settings.enabled) {
      return this.persistManual(order, actor, inputHash, 'FEATURE_DISABLED', 0, { input: 0, output: 0, thoughts: 0 }, replaceExisting, nextAttempts);
    }
    if (delivery.length === 0 || returned.length === 0) {
      return this.persistManual(order, actor, inputHash, 'MISSING_PHOTOS', 0, { input: 0, output: 0, thoughts: 0 }, replaceExisting, nextAttempts);
    }

    const started = Date.now();
    let loadedImages: Awaited<ReturnType<typeof this.loadAllImages>>;
    try {
      loadedImages = await this.loadAllImages(delivery, receipt, returned);
    } catch (error) {
      console.warn('[ai-damage-assessment] tải ảnh thất bại:', error instanceof Error ? error.message : String(error));
      return this.persistManual(
        order,
        actor,
        inputHash,
        'IMAGE_DOWNLOAD_FAILED',
        Date.now() - started,
        { input: 0, output: 0, thoughts: 0 },
        replaceExisting,
        nextAttempts,
      );
    }

    try {
      const result = await this.deps.ai.compareImages(loadedImages);
      const latencyMs = Date.now() - started;
      const reason = this.manualReason(result, delivery.length, returned.length);
      if (reason) {
        return this.persistManual(
          order,
          actor,
          inputHash,
          reason,
          latencyMs,
          result.usage,
          replaceExisting,
          nextAttempts,
          AI_ANSWERED_MANUAL_REASONS.has(reason) ? result.confidence : undefined,
        );
      }

      const document = await this.saveOnce(
        {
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
          attempts: nextAttempts,
          createdAt: this.deps.now?.() ?? new Date(),
        },
        replaceExisting,
      );
      return this.toDto(document, false);
    } catch (error) {
      const reason: DamageAssessmentManualReason =
        error instanceof InvalidDamageAssessmentResponseError ? 'INVALID_RESPONSE' : 'GEMINI_ERROR';
      console.warn('[ai-damage-assessment] chuyển sang kiểm tra bằng mắt:', error instanceof Error ? error.message : String(error));
      return this.persistManual(
        order,
        actor,
        inputHash,
        reason,
        Date.now() - started,
        { input: 0, output: 0, thoughts: 0 },
        replaceExisting,
        nextAttempts,
      );
    }
  }

  private async loadAllImages(
    delivery: Array<{ url: string }>,
    receipt: Array<{ url: string }>,
    returned: Array<{ url: string }>,
  ) {
    const total = { bytes: 0 };
    const loadGroup = async (photos: Array<{ url: string }>, label: string) =>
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
    return { deliveryPhotos, receiptPhotos, returnPhotos };
  }

  private isTransientManual(document: IAiDamageAssessment): boolean {
    return (
      document.status === 'NEEDS_MANUAL_REVIEW' &&
      document.manualReviewReason != null &&
      TRANSIENT_MANUAL_REASONS.has(document.manualReviewReason)
    );
  }

  private manualReason(
    result: Awaited<ReturnType<DamageAssessmentAi['compareImages']>>,
    deliveryCount: number,
    returnCount: number,
  ): DamageAssessmentManualReason | null {
    if (!result.analysisPossible) return 'POOR_IMAGE_QUALITY';
    if (!result.sameToy) return 'NOT_SAME_TOY';
    if (!result.comparableViews) return 'NOT_COMPARABLE';
    if (result.assessment === 'INSUFFICIENT_EVIDENCE') return 'POOR_IMAGE_QUALITY';
    if (result.confidence < this.deps.settings.confidenceThreshold) return 'LOW_CONFIDENCE';
    const hasInvalidIndex = result.findings.some(
      (finding) =>
        finding.deliveryPhotoIndexes.some((idx) => idx < 1 || idx > deliveryCount) ||
        finding.returnPhotoIndexes.some((idx) => idx < 1 || idx > returnCount),
    );
    if (hasInvalidIndex) return 'INVALID_RESPONSE';
    return null;
  }

  private maxAttempts(): number {
    return this.deps.settings.maxAttemptsPerOrder ?? 3;
  }

  private async persistManual(
    order: IRentalOrder,
    actor: RequestActor,
    inputHash: string,
    reason: DamageAssessmentManualReason,
    latencyMs: number,
    tokenUsage: { input: number; output: number; thoughts: number },
    replaceExisting: boolean,
    attempts: number,
    confidence?: number,
  ): Promise<DamageAssessmentDto> {
    const document = await this.saveOnce(
      {
        orderId: order._id,
        requestedBy: new mongoose.Types.ObjectId(actor.userId),
        status: 'NEEDS_MANUAL_REVIEW',
        ...(confidence !== undefined ? { confidence } : {}),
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
        attempts,
        createdAt: this.deps.now?.() ?? new Date(),
      },
      replaceExisting,
    );
    return this.toDto(document, false);
  }

  private async saveOnce(data: IAiDamageAssessment, replaceExisting: boolean): Promise<IAiDamageAssessment> {
    if (replaceExisting && typeof this.assessmentModel.findOneAndUpdate === 'function') {
      const unsetFields: Record<string, 1> =
        data.status === 'COMPLETED'
          ? { manualReviewReason: 1 }
          : { assessment: 1, summary: 1, ...(data.confidence === undefined ? { confidence: 1 } : {}) };
      const updated = await this.assessmentModel
        .findOneAndUpdate(
          { orderId: data.orderId, inputHash: data.inputHash },
          { $set: data, $unset: unsetFields },
          { upsert: true, new: true },
        )
        .lean();
      if (updated) return updated;
    }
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
      const attempts = document.attempts ?? 1;
      const maxAttempts = this.maxAttempts();
      return {
        status: 'NEEDS_MANUAL_REVIEW',
        message: MANUAL_MESSAGE,
        ...(document.manualReviewReason ? { reason: document.manualReviewReason } : {}),
        // Bản ghi cũ của ảnh mờ, khác món… chưa lưu độ tin cậy: vẫn trả ngưỡng.
        ...(document.manualReviewReason && AI_ANSWERED_MANUAL_REASONS.has(document.manualReviewReason)
          ? {
              ...(document.confidence != null ? { confidence: document.confidence } : {}),
              ...(document.threshold != null ? { threshold: document.threshold } : {}),
            }
          : {}),
        attempts,
        maxAttempts,
        ...(this.isTransientManual(document) && attempts >= maxAttempts ? { attemptsExhausted: true } : {}),
        cached,
      };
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
