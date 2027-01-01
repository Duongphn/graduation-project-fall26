import { Router } from 'express';
import { RentalOrderController } from '../controllers/rental-order.controller.js';
import { RentalDamageAssessmentController } from '../controllers/rental-damage-assessment.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActor } from '../middlewares/require-actor.js';
import { rentalPhotoUpload } from '../middlewares/upload.middleware.js';
import { type RentalOrderService } from '../services/rental-order.service.js';
import { type RentalDamageAssessmentService } from '../services/rental-damage-assessment.service.js';

export function createRentalOrderRouter(
  service: RentalOrderService,
  damageAssessmentService: RentalDamageAssessmentService,
): Router {
  const router = Router();
  const controller = new RentalOrderController(service);
  const damageController = new RentalDamageAssessmentController(damageAssessmentService);

  router.post('/quote', authenticate, requireActor, controller.quote);
  router.post('/', authenticate, requireActor, controller.create);
  router.get('/', authenticate, controller.list);
  router.get('/:id/history', authenticate, controller.history);
  router.get('/:id', authenticate, controller.get);
  router.patch('/:id/delivery', authenticate, requireActor, controller.updateDelivery);
  router.post('/:id/accept', authenticate, requireActor, controller.accept);
  router.post('/:id/reject', authenticate, requireActor, controller.reject);
  router.post('/:id/cancel', authenticate, requireActor, controller.cancel);
  // UC09: nhập voucher khi thanh toán — xem trước, rồi gửi kèm voucherCode trong body của /pay
  router.get('/:id/vouchers', authenticate, requireActor, controller.voucherOptions);
  router.post('/:id/voucher-preview', authenticate, requireActor, controller.previewVoucher);
  router.post('/:id/pay', authenticate, requireActor, controller.pay);
  router.post('/:id/ship', authenticate, requireActor, rentalPhotoUpload, controller.ship);
  router.post('/:id/receive', authenticate, requireActor, rentalPhotoUpload, controller.receive);
  router.post('/:id/return', authenticate, requireActor, rentalPhotoUpload, controller.returnToy);
  router.get('/:id/damage-assessment', authenticate, damageController.getLatest);
  router.post('/:id/damage-assessment', authenticate, damageController.assess);
  router.post('/:id/settle', authenticate, requireActor, rentalPhotoUpload, controller.settle);
  // Khiếu nại (UC17–UC18): người thuê mở, hai bên xem, bên bị khiếu nại phản hồi một lần
  router.post('/:id/complaints', authenticate, requireActor, rentalPhotoUpload, controller.openComplaint);
  // Chủ đồ báo người thuê quá hạn không trả đồ: mở khiếu nại để Admin phán quyết tiền cọc
  router.post('/:id/not-returned', authenticate, requireActor, controller.reportNotReturned);
  router.get('/:id/dispute', authenticate, controller.getDispute);
  router.post('/:id/dispute/response', authenticate, requireActor, rentalPhotoUpload, controller.respondToDispute);

  return router;
}
