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
  it('chỉ trả đúng thông báo kiểm tra bằng mắt khi confidence dưới 80%', async () => {
    const { service, assessmentModel } = setup(result(0.79));
    await expect(service.assess(actor, orderId.toString())).resolves.toEqual({
      status: 'NEEDS_MANUAL_REVIEW',
      message: 'cần kiểm tra bằng mắt',
      cached: false,
    });
    expect(assessmentModel.create).toHaveBeenCalledWith(expect.objectContaining({
      status: 'NEEDS_MANUAL_REVIEW',
      manualReviewReason: 'LOW_CONFIDENCE',
    }));
  });

  it('cho phép hiển thị gợi ý khi confidence bằng đúng 80%', async () => {
    const { service } = setup(result(0.8));
    const response = await service.assess(actor, orderId.toString());
    expect(response).toMatchObject({ status: 'COMPLETED', assessment: 'POSSIBLE_DAMAGE', confidence: 0.8 });
  });

  it('ẩn toàn bộ chi tiết AI và trả kiểm tra bằng mắt khi Gemini lỗi', async () => {
    const { service } = setup(new Error('Gemini unavailable'));
    await expect(service.assess(actor, orderId.toString())).resolves.toEqual({
      status: 'NEEDS_MANUAL_REVIEW',
      message: 'cần kiểm tra bằng mắt',
      cached: false,
    });
  });
});
