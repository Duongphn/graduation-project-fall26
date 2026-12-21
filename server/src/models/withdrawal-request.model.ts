import mongoose, { Schema } from 'mongoose';

const withdrawalRequestSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Mã hiển thị cho người dùng, vd. WD1763452800000123
    code: { type: String },
    amount: { type: Number, required: true },
    bankInfo: {
        bankName: { type: String, required: true },
        accountNumber: { type: String, required: true },
        accountHolderName: { type: String, required: true }
    },
    status: { type: String, required: true, default: 'pending' },
    processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // Lúc Admin chuyển khoản xong (completed) hoặc từ chối và hoàn tiền (rejected)
    processedAt: { type: Date },
    notes: { type: String },
    // UC23, DEF-ST-99: mã giao dịch ngân hàng Admin nhập khi xác nhận đã chuyển khoản
    bankReference: { type: String }
}, { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } });

// Tạo các Index đồng bộ tuyệt đối với Atlas
withdrawalRequestSchema.index(
    { userId: 1 },
    { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_per_user' }
);
withdrawalRequestSchema.index({ userId: 1, createdAt: -1 }, { name: 'user_requests' });
withdrawalRequestSchema.index({ status: 1, createdAt: -1 }, { name: 'admin_queue' });

export const WithdrawalRequest = mongoose.models.WithdrawalRequest || mongoose.model('WithdrawalRequest', withdrawalRequestSchema);

export default WithdrawalRequest;
