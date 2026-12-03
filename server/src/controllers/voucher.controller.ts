import type { NextFunction, Request, Response } from 'express';
import type { VoucherService } from '../services/voucher.service.js';
import { getAdminContext } from '../utils/admin-context.js';
import { sendPaginated } from '../utils/response.js';
import {
  adminVoucherListQuerySchema,
  createVoucherSchema,
  updateVoucherSchema,
} from '../validations/voucher.validation.js';

/** Admin quản lý voucher đơn thuê (UC36). Mọi route chạy sau authenticate + requireAdmin. */
export class VoucherController {
  public constructor(private readonly service: VoucherService) {}

  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = adminVoucherListQuerySchema.parse(req.query);
      const { items, total } = await this.service.list(query);
      sendPaginated(res, items, query, total);
    } catch (err) {
      next(err);
    }
  };

  public create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = createVoucherSchema.parse(req.body ?? {});
      const data = await this.service.create(getAdminContext(req), input);
      res.status(201).json({ success: true, data, message: 'Đã tạo voucher.' });
    } catch (err) {
      next(err);
    }
  };

  public update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = updateVoucherSchema.parse(req.body ?? {});
      const data = await this.service.update(getAdminContext(req), req.params.id as string, input);
      res.status(200).json({ success: true, data, message: 'Đã cập nhật voucher.' });
    } catch (err) {
      next(err);
    }
  };

  public disable = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.disable(getAdminContext(req), req.params.id as string);
      res.status(200).json({ success: true, data, message: 'Đã tắt voucher.' });
    } catch (err) {
      next(err);
    }
  };
}
