import mongoose, { type Model } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { DamageAssessmentAi, DamageImageLoader } from '../src/interfaces/damage-assessment.ports.js';
import type { IAiDamageAssessment } from '../src/models/ai-damage-assessment.model.js';
import type { IRentalOrder } from '../src/models/rental-order.model.js';
import { RentalDamageAssessmentService } from '../src/services/rental-damage-assessment.service.js';
import type { DamageAssessmentAiResult } from '../src/types/damage-assessment.types.js';

const ownerId = new mongoose.Types.ObjectId('66b000000000000000000001');
const orderId = new mongoose.Types.ObjectId('66b000000000000000000002');
const photo = (name: string) => ({ url: `https://res.cloudinary.com/test/image/upload/${name}.jpg`, publicId: `toyflow/${name}` });

const order = {
  _id: orderId,
  ownerId,
  renterId: new mongoose.Types.ObjectId('66b000000000000000000003'),
  toyId: new mongoose.Types.ObjectId('66b000000000000000000004'),
  status: 'RETURNING',
  handover: { ownerPhotos: [photo('delivery')], renterPhotos: [], shippedAt: new Date(), receivedAt: new Date() },
  returnInfo: { photos: [photo('return')], requestedAt: new Date(), lateDays: 0, lateFee: 0 },
} as unknown as IRentalOrder;

class FakeAi implements DamageAssessmentAi {
  public readonly modelName = 'fake-gemini';
  public constructor(private readonly result: DamageAssessmentAiResult | Error) {}
  public async compareImages(): Promise<DamageAssessmentAiResult> {
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

const loader: DamageImageLoader = {
  async load() {
    return { data: 'aW1hZ2U=', mimeType: 'image/jpeg', byteLength: 5 };
  },
};

const result = (confidence: number): DamageAssessmentAiResult => ({
  analysisPossible: true,
  sameToy: true,
  comparableViews: true,
  confidence,
  assessment: 'POSSIBLE_DAMAGE',
  summary: 'Có một vết nứt mới có thể nhìn thấy.',
  findings: [{ category: 'CRACK', severity: 'MEDIUM', description: 'Vết nứt ở cạnh trái.', deliveryPhotoIndexes: [1], returnPhotoIndexes: [1] }],
  usage: { input: 10, output: 5, thoughts: 2 },
});

function setup(aiResult: DamageAssessmentAiResult | Error) {
  const rentalOrderModel = {
    findById: vi.fn(() => ({ lean: vi.fn(async () => order) })),
  } as unknown as Model<IRentalOrder>;
  const assessmentModel = {
    findOne: vi.fn(() => ({ lean: vi.fn(async () => null) })),
    create: vi.fn(async (data: IAiDamageAssessment) => ({ toObject: () => data })),
  } as unknown as Model<IAiDamageAssessment>;
  const service = new RentalDamageAssessmentService({
    ai: new FakeAi(aiResult),
    imageLoader: loader,
    settings: { enabled: true, confidenceThreshold: 0.8, maxTotalBytes: 1024, promptVersion: 'v1' },
    rentalOrderModel,
    assessmentModel,
  });
  return { service, assessmentModel };
}

const actor = { userId: ownerId.toString(), actorType: 'USER' as const };

describe('RentalDamageAssessmentService', () => {
  it('trả thông báo kiểm tra bằng mắt kèm độ tin cậy và ngưỡng khi confidence dưới 80%', async () => {
    const { service, assessmentModel } = setup(result(0.79));
    await expect(service.assess(actor, orderId.toString())).resolves.toEqual({
      status: 'NEEDS_MANUAL_REVIEW',
      message: 'cần kiểm tra bằng mắt',
      reason: 'LOW_CONFIDENCE',
      confidence: 0.79,
      threshold: 0.8,
      attempts: 1,
      maxAttempts: 3,
      cached: false,
    });
    expect(assessmentModel.create).toHaveBeenCalledWith(expect.objectContaining({
      status: 'NEEDS_MANUAL_REVIEW',
      manualReviewReason: 'LOW_CONFIDENCE',
      confidence: 0.79,
    }));
  });

  it('cho phép hiển thị gợi ý khi confidence bằng đúng 80%', async () => {
    const { service } = setup(result(0.8));
    const response = await service.assess(actor, orderId.toString());
    expect(response).toMatchObject({ status: 'COMPLETED', assessment: 'POSSIBLE_DAMAGE', confidence: 0.8 });
  });

  // DEF-ST-98 (STC_AI_17, STC_AI_21): AI đã trả lời thì luôn kèm độ tin cậy và ngưỡng.
  it.each([
    ['POOR_IMAGE_QUALITY', { analysisPossible: false }],
    ['POOR_IMAGE_QUALITY', { assessment: 'INSUFFICIENT_EVIDENCE' as const }],
    ['NOT_SAME_TOY', { sameToy: false }],
    ['NOT_COMPARABLE', { comparableViews: false }],
  ])('trả độ tin cậy và ngưỡng khi AI trả lời %s', async (reason, change) => {
    const { service } = setup({ ...result(0.35), ...change });
    await expect(service.assess(actor, orderId.toString())).resolves.toMatchObject({
      status: 'NEEDS_MANUAL_REVIEW',
      reason,
      confidence: 0.35,
      threshold: 0.8,
    });
  });

  it('ẩn toàn bộ chi tiết AI và trả kiểm tra bằng mắt khi Gemini lỗi', async () => {
    const { service } = setup(new Error('Gemini unavailable'));
    await expect(service.assess(actor, orderId.toString())).resolves.toEqual({
      status: 'NEEDS_MANUAL_REVIEW',
      message: 'cần kiểm tra bằng mắt',
      reason: 'GEMINI_ERROR',
      attempts: 1,
      maxAttempts: 3,
      cached: false,
    });
  });

  it('getLatest trả kết quả đã lưu để reload trang không bị mất', async () => {
    const rentalOrderModel = {
      findById: vi.fn(() => ({ lean: vi.fn(async () => ({ ...order, status: 'DISPUTING' })) })),
    } as unknown as Model<IRentalOrder>;
    const assessmentModel = {
      findOne: vi.fn(() => ({
        lean: vi.fn(async () => ({
          status: 'COMPLETED',
          assessment: 'POSSIBLE_DAMAGE',
          confidence: 0.92,
          summary: 'Có vết nứt mới.',
          findings: result(0.92).findings,
          threshold: 0.8,
        })),
      })),
    } as unknown as Model<IAiDamageAssessment>;
    const service = new RentalDamageAssessmentService({
      ai: new FakeAi(result(0.92)),
      imageLoader: loader,
      settings: { enabled: true, confidenceThreshold: 0.8, maxTotalBytes: 1024, promptVersion: 'v2' },
      rentalOrderModel,
      assessmentModel,
    });
    const adminActor = { userId: new mongoose.Types.ObjectId().toString(), actorType: 'ADMIN' as const };
    const latest = await service.getLatest(adminActor, orderId.toString());
    expect(latest).toMatchObject({ status: 'COMPLETED', confidence: 0.92, cached: true });
  });

  it('giới hạn số lần thử lại khi đã đạt maxAttemptsPerOrder', async () => {
    const ai = new FakeAi(new Error('Gemini unavailable'));
    const compareSpy = vi.spyOn(ai, 'compareImages');
    const rentalOrderModel = {
      findById: vi.fn(() => ({ lean: vi.fn(async () => order) })),
    } as unknown as Model<IRentalOrder>;
    const assessmentModel = {
      findOne: vi.fn(() => ({
        lean: vi.fn(async () => ({
          status: 'NEEDS_MANUAL_REVIEW',
          manualReviewReason: 'GEMINI_ERROR',
          threshold: 0.8,
          attempts: 3,
        })),
      })),
    } as unknown as Model<IAiDamageAssessment>;
    const service = new RentalDamageAssessmentService({
      ai,
      imageLoader: loader,
      settings: { enabled: true, confidenceThreshold: 0.8, maxTotalBytes: 1024, maxAttemptsPerOrder: 3, promptVersion: 'v2' },
      rentalOrderModel,
      assessmentModel,
    });
    const res = await service.assess(actor, orderId.toString());
    expect(compareSpy).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      status: 'NEEDS_MANUAL_REVIEW',
      attemptsExhausted: true,
      attempts: 3,
      maxAttempts: 3,
      cached: true,
    });
  });
});
