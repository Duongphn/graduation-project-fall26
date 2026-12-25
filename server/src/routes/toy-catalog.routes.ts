import { Router } from 'express';
import { ToyCatalogController } from '../controllers/toy-catalog.controller.js';
import { optionalAuth } from '../middlewares/optional-auth.js';
import type { ToyCatalogService } from '../services/toy-catalog.service.js';

/**
 * Router công khai của /toys — KHÔNG dùng requireActor.
 * Router đăng tin được gắn trước router này, nên /mine đã được xử lý trước khi tới `/:toyId`.
 * `/showcase` phải khai báo trước `/:toyId` để không bị hiểu là một toyId.
 */
export function createToyCatalogRouter(
  service: ToyCatalogService,
  controller: ToyCatalogController = new ToyCatalogController(service),
): Router {
  const router = Router();

  router.get('/', controller.search);
  router.get('/showcase', controller.list);
  // Khách cũng xem được; người đã đăng nhập biết thêm đơn đang giữ món đồ có phải của mình không
  router.get('/:toyId/availability', optionalAuth, controller.getAvailability);
  router.get('/:toyId', controller.getDetail);

  return router;
}
