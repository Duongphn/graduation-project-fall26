import { Router } from 'express';

import { ToyBoxController } from '../controllers/toy-box.controller.js';
import { requireActor } from '../middlewares/require-actor.js';
import type { ToyBoxService } from '../services/toy-box.service.js';

/** Router gắn tại /api/v1/toy-box, sau authenticate (UC38). */
export function createToyBoxRouter(service: ToyBoxService): Router {
  const router = Router();
  const controller = new ToyBoxController(service);

  router.use(requireActor);
  router.get('/', controller.list);
  router.get('/:itemId/relist-draft', controller.relistDraft);
  router.post('/:itemId/relisted', controller.markRelisted);
  router.delete('/:itemId', controller.remove);

  return router;
}
