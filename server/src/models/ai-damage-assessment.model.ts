import mongoose, { type Model, Schema, type Types } from 'mongoose';
import {
  DAMAGE_ASSESSMENTS,
  DAMAGE_CATEGORIES,
  DAMAGE_SEVERITIES,
  type DamageAssessment,
  type DamageAssessmentManualReason,
  type DamageFinding,
} from '../types/damage-assessment.types.js';

export interface IAiDamageAssessment {
  orderId: Types.ObjectId;
  requestedBy: Types.ObjectId;
  status: 'COMPLETED' | 'NEEDS_MANUAL_REVIEW';
  assessment?: DamageAssessment;
  confidence?: number;
  summary?: string;
  findings: DamageFinding[];
  manualReviewReason?: DamageAssessmentManualReason;
  modelName: string;
  promptVersion: string;
  threshold: number;
  inputHash: string;
  deliveryPhotoCount: number;
  receiptPhotoCount: number;
  returnPhotoCount: number;
  tokenUsage: { input: number; output: number; thoughts: number };
  latencyMs: number;
  attempts?: number;
  createdAt: Date;
}

const findingSchema = new Schema<DamageFinding>(
  {
    category: { type: String, required: true, enum: DAMAGE_CATEGORIES },
    severity: { type: String, required: true, enum: DAMAGE_SEVERITIES },
    description: { type: String, required: true, maxlength: 300 },
    deliveryPhotoIndexes: { type: [Number], default: [] },
    returnPhotoIndexes: { type: [Number], default: [] },
  },
  { _id: false },
);

const aiDamageAssessmentSchema = new Schema<IAiDamageAssessment>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'RentalOrder', required: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, required: true, enum: ['COMPLETED', 'NEEDS_MANUAL_REVIEW'] },
    assessment: { type: String, enum: DAMAGE_ASSESSMENTS },
    confidence: { type: Number, min: 0, max: 1 },
    summary: { type: String, maxlength: 500 },
    findings: { type: [findingSchema], default: [] },
    manualReviewReason: { type: String },
    modelName: { type: String, required: true },
    promptVersion: { type: String, required: true },
    threshold: { type: Number, required: true, min: 0, max: 1 },
    inputHash: { type: String, required: true },
    deliveryPhotoCount: { type: Number, required: true, min: 0 },
    receiptPhotoCount: { type: Number, required: true, min: 0 },
    returnPhotoCount: { type: Number, required: true, min: 0 },
    tokenUsage: {
      input: { type: Number, required: true, default: 0, min: 0 },
      output: { type: Number, required: true, default: 0, min: 0 },
      thoughts: { type: Number, required: true, default: 0, min: 0 },
    },
    latencyMs: { type: Number, required: true, default: 0, min: 0 },
    attempts: { type: Number, required: true, default: 1, min: 1 },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: false } },
);

aiDamageAssessmentSchema.index(
  { orderId: 1, inputHash: 1 },
  { unique: true, name: 'order_input_unique' },
);
aiDamageAssessmentSchema.index({ orderId: 1, createdAt: -1 }, { name: 'order_created' });

export const AiDamageAssessment: Model<IAiDamageAssessment> =
  (mongoose.models.AiDamageAssessment as Model<IAiDamageAssessment>) ||
  mongoose.model<IAiDamageAssessment>('AiDamageAssessment', aiDamageAssessmentSchema);
