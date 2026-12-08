import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { toRatingSummary, toReviewDto } from '../../src/services/review.mapper.js';
import {
  validateReviewListQuery,
  validateSubmitReviewInput,
} from '../../src/validations/review.validation.js';
import type { IReview } from '../../src/models/review.model.js';

describe('Đánh giá sau thuê (reviews)', () => {
  it('UT-RW-01 gửi đánh giá hợp lệ: userRating, toyRating, comment đã cắt khoảng trắng', () => {
    expect(validateSubmitReviewInput({ userRating: 5, toyRating: 4, comment: '  Rất tốt  ' })).toEqual({
      userRating: 5,
      toyRating: 4,
      comment: 'Rất tốt',
    });
  });

  it('UT-RW-02 điểm phải là số nguyên 1–5', () => {
    for (const bad of [0, 6, 4.5, '5', null, undefined]) {
      expect(() => validateSubmitReviewInput({ userRating: bad })).toThrow(/1 đến 5/);
    }
    expect(() => validateSubmitReviewInput({ userRating: 5, toyRating: 0 })).toThrow(/đồ chơi/);
  });

  it('UT-RW-03 bình luận chỉ có khoảng trắng coi như không có; quá 1000 ký tự bị từ chối', () => {
    expect(validateSubmitReviewInput({ userRating: 3, comment: '    ' })).toEqual({ userRating: 3 });
    expect(() => validateSubmitReviewInput({ userRating: 3, comment: 'x'.repeat(1001) })).toThrow(/1000/);
    expect(() => validateSubmitReviewInput({ userRating: 3, comment: 42 })).toThrow(/Nhận xét/);
  });

  it('UT-RW-04 body không phải object bị từ chối', () => {
    expect(() => validateSubmitReviewInput(null)).toThrow(/không hợp lệ/);
  });

  it('UT-RW-05 query danh sách: mặc định page=1, limit=20; limit > 50 bị từ chối (không kẹp)', () => {
    expect(validateReviewListQuery({})).toEqual({ page: 1, limit: 20 });
    expect(validateReviewListQuery({ page: '2', limit: '50', role: 'owner' })).toEqual({ page: 2, limit: 50, role: 'owner' });
    expect(() => validateReviewListQuery({ limit: '51' })).toThrow(/limit/);
    expect(() => validateReviewListQuery({ page: '0' })).toThrow(/page/);
    expect(() => validateReviewListQuery({ role: 'admin' })).toThrow(/role/);
  });

  it('UT-RW-06 toRatingSummary: trung bình làm tròn 1 chữ số, null khi chưa có đánh giá', () => {
    expect(toRatingSummary(undefined)).toEqual({ average: null, count: 0 });
    expect(toRatingSummary({ sum: 0, count: 0 })).toEqual({ average: null, count: 0 });
    expect(toRatingSummary({ sum: 9, count: 2 })).toEqual({ average: 4.5, count: 2 });
    expect(toRatingSummary({ sum: 14, count: 3 })).toEqual({ average: 4.7, count: 3 });
  });

  it('UT-RW-07 toReviewDto chỉ lộ id/tên/avatar người đánh giá, bỏ toyRating null và comment rỗng', () => {
    const id = new Types.ObjectId();
    const review = {
      _id: id,
      direction: 'RENTER_TO_OWNER',
      userRating: 4,
      toyRating: null,
      comment: '',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    } as unknown as IReview;
    const dto = toReviewDto(review, { id: 'u1', fullName: 'Nguyễn A' });
    expect(dto).toEqual({
      id: id.toString(),
      direction: 'RENTER_TO_OWNER',
      reviewer: { id: 'u1', fullName: 'Nguyễn A' },
      userRating: 4,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
  });
});
