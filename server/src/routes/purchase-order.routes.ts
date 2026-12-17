import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActor } from '../middlewares/require-actor.js';
import { PurchaseOrderController } from '../controllers/purchase-order.controller.js';
import { type PurchaseOrderService } from '../services/purchase-order.service.js';

export function createPurchaseOrderRouter(service: PurchaseOrderService): Router {
  const router = Router();
  const controller = new PurchaseOrderController(service);

  // Báo giá trước khi mua (tính giá món, phí vận chuyển)
  router.post('/quote', controller.quote);

  // Mua ngay bằng ví ToyFlow (khóa tin, trừ ví vào Escrow, chuyển sang PAID)
  router.post('/buy-now', authenticate, requireActor, controller.buyNow);

  // Danh sách đơn tôi đã mua
  router.get('/mine', authenticate, requireActor, controller.listMine);

  // Danh sách đơn tôi đã bán
  router.get('/sold', authenticate, requireActor, controller.listSold);

  // Seller xác nhận gửi hàng, cung cấp mã vận đơn và ảnh (PAID -> SHIPPING)
  router.post('/:orderId/ship', authenticate, requireActor, controller.ship);

  // Buyer xác nhận đã giao hàng và tải ảnh nhận hàng (SHIPPING -> DELIVERED)
  router.post('/:orderId/deliver', authenticate, requireActor, controller.deliver);

  // Buyer xác nhận đã nhận hàng & hài lòng (SHIPPING | DELIVERED -> COMPLETED, quyết toán Escrow)
  router.post('/:orderId/receive', authenticate, requireActor, controller.receive);

  // Người mua hoặc người bán hủy đơn chưa gửi hàng (PAID -> CANCELLED, hoàn 100%)
  router.post('/:orderId/cancel', authenticate, requireActor, controller.cancel);

  // Xem chi tiết đơn mua
  router.get('/:orderId', authenticate, requireActor, controller.getDetail);

  return router;
}
