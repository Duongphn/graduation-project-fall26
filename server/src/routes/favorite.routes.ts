import { Router } from 'express';
import { FavoriteController } from '../controllers/favorite.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActor } from '../middlewares/require-actor.js';
import type { FavoriteService } from '../services/favorite.service.js';

/**
 * Danh sách yêu thích của người đang đăng nhập (chỉ tài khoản USER). Mounted at `/favorites`.
 * PUT/DELETE theo toyId để lưu và bỏ lưu đều idempotent.
 */
export function createFavoriteRouter(service: FavoriteService): Router {
  const router = Router();
  const controller = new FavoriteController(service);

  router.use(authenticate, requireActor);
  router.get('/', controller.list);
  router.get('/ids', controller.listIds);
  router.put('/:toyId', controller.add);
  router.delete('/:toyId', controller.remove);

  return router;
}
