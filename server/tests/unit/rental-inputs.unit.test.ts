import { describe, expect, it } from 'vitest';
import {
  validateCancelRentalInput,
  validateDisputeResponseInput,
  validateRejectRentalInput,
  validateRentalPeriodInput,
  validateRenterComplaintInput,
  validateReturnRentalInput,
  validateSettleRentalInput,
} from '../../src/validations/rental-order.validation.js';
import { AppError } from '../../src/utils/app-error.js';

const TOY = '64b7f0c2a1b2c3d4e5f60718';

describe('Kiểm tra dữ liệu đầu vào đơn thuê (rental-order.validation)', () => {
  it('UT-RV-01 validateRentalPeriodInput nhận toyId + ngày hợp lệ', () => {
    expect(validateRentalPeriodInput({ toyId: TOY, startDate: '2026-12-10', endDate: '2026-12-12' })).toEqual({
      toyId: TOY,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
    });
  });

  it('UT-RV-02 validateRentalPeriodInput từ chối toyId sai, ngày sai định dạng, ngày không tồn tại', () => {
    expect(() => validateRentalPeriodInput({ toyId: 'abc', startDate: '2026-12-10', endDate: '2026-12-12' })).toThrow(/toyId/);
    expect(() => validateRentalPeriodInput({ toyId: TOY, startDate: '10/12/2026', endDate: '2026-12-12' })).toThrow(/startDate/);
    expect(() => validateRentalPeriodInput({ toyId: TOY, startDate: '2026-12-10', endDate: '2026-02-30' })).toThrow(/endDate/);
    expect(() => validateRentalPeriodInput(null)).toThrow(AppError);
  });

  it('UT-RV-03 lý do từ chối/hủy: cắt khoảng trắng, phải dài 5–500 ký tự', () => {
    expect(validateRejectRentalInput({ reason: '  Đồ đang hỏng  ' })).toEqual({ reason: 'Đồ đang hỏng' });
    expect(() => validateRejectRentalInput({ reason: '  abc  ' })).toThrow(/5 đến 500/);
    expect(() => validateRejectRentalInput({ reason: 'x'.repeat(501) })).toThrow(AppError);
    expect(() => validateRejectRentalInput({ reason: 123 })).toThrow(/chuỗi/);
    expect(validateCancelRentalInput({ reason: 'Đổi kế hoạch' })).toEqual({ reason: 'Đổi kế hoạch' });
    expect(() => validateCancelRentalInput({})).toThrow(AppError);
  });

  it('UT-RV-04 quyết toán GOOD không cần mô tả', () => {
    expect(validateSettleRentalInput({ result: 'GOOD', description: 'bỏ qua' })).toEqual({ result: 'GOOD' });
  });

  it('UT-RV-05 quyết toán DAMAGED bắt buộc mô tả 10–1000 ký tự', () => {
    expect(validateSettleRentalInput({ result: 'DAMAGED', description: '  Gãy bánh xe trước  ' })).toEqual({
      result: 'DAMAGED',
      description: 'Gãy bánh xe trước',
    });
    expect(() => validateSettleRentalInput({ result: 'DAMAGED', description: 'ngắn' })).toThrow(/10 đến 1000/);
    expect(() => validateSettleRentalInput({ result: 'DAMAGED' })).toThrow(AppError);
  });

  it('UT-RV-06 kết quả quyết toán khác GOOD/DAMAGED bị từ chối', () => {
    expect(() => validateSettleRentalInput({ result: 'good' })).toThrow(/GOOD/);
  });

  it('UT-RV-07 ghi chú trả đồ: tùy chọn, tối đa 500 ký tự, chỉ khoảng trắng coi như không có', () => {
    expect(validateReturnRentalInput(undefined)).toEqual({});
    expect(validateReturnRentalInput({ note: '   ' })).toEqual({});
    expect(validateReturnRentalInput({ note: ' Đã gửi GHN ' })).toEqual({ note: 'Đã gửi GHN' });
    expect(() => validateReturnRentalInput({ note: 'x'.repeat(501) })).toThrow(/500/);
    expect(() => validateReturnRentalInput({ note: 5 })).toThrow(AppError);
  });

  it('UT-RV-08 khiếu nại của người thuê (UC17): lý do trong danh sách, mô tả 10–1000 ký tự', () => {
    expect(validateRenterComplaintInput({ reason: 'MISSING_PARTS', description: 'Thiếu 2 mảnh ghép' })).toEqual({
      reason: 'MISSING_PARTS',
      description: 'Thiếu 2 mảnh ghép',
    });
    expect(() => validateRenterComplaintInput({ reason: 'DAMAGED_ON_RETURN', description: 'x'.repeat(20) })).toThrow(/lý do/);
    expect(() => validateRenterComplaintInput({ reason: 'OTHER', description: 'ngắn' })).toThrow(/10 đến 1000/);
  });

  it('UT-RV-09 phản hồi khiếu nại (UC18): 10–1000 ký tự sau khi cắt khoảng trắng', () => {
    expect(validateDisputeResponseInput({ message: '  Tôi đã gửi đủ đồ  ' })).toEqual({ message: 'Tôi đã gửi đủ đồ' });
    expect(() => validateDisputeResponseInput({ message: '         a' })).toThrow(AppError);
    expect(() => validateDisputeResponseInput(null)).toThrow(AppError);
  });
});
