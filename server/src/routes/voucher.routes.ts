import { Router } from 'express';
import { VoucherController } from '../controllers/voucher.controller.js';
import { requireAdmin } from '../middlewares/require-admin.js';
import type { VoucherService } from '../services/voucher.service.js';

/**
 * Admin phát hành và quản lý voucher đơn thuê (UC36). Mounted at `/admin/vouchers` behind
 * `authenticate`. Người thuê dùng voucher qua POST /rentals/:id/voucher-preview và /rentals/:id/pay.
 */
export function createAdminVoucherRouter(service: VoucherService): Router {
  const router = Router();
  const controller = new VoucherController(service);

  router.use(requireAdmin);
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.patch('/:id', controller.update);
  router.post('/:id/disable', controller.disable);

  return router;
}
