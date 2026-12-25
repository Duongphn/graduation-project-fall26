import type { RequestHandler } from 'express';

import type { ToyBoxService } from '../services/toy-box.service.js';
import { AppError } from '../utils/app-error.js';
import {
  markRelistedSchema,
  toyBoxItemParamsSchema,
  toyBoxListQuerySchema,
} from '../validations/toy-box.validation.js';

const actorId = (auth: { userId?: string } | undefined): string => {
  if (!auth?.userId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  }
  return auth.userId;
};

/** /toy-box (UC38): đồ chơi đã mua / được tặng của người đang đăng nhập */
export class ToyBoxController {
  public constructor(private readonly service: ToyBoxService) {}

  public list: RequestHandler = async (req, res, next) => {
    try {
      const { filter } = toyBoxListQuerySchema.parse(req.query);
      const data = await this.service.list(actorId(req.auth), filter);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  public relistDraft: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const { itemId } = toyBoxItemParamsSchema.parse(req.params);
      const data = await this.service.getRelistDraft(userId, itemId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  public markRelisted: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const { itemId } = toyBoxItemParamsSchema.parse(req.params);
      const { toyId } = markRelistedSchema.parse(req.body);
      const data = await this.service.markRelisted(userId, itemId, toyId);
      res.status(200).json({ success: true, data, message: 'Đã gắn tin đăng lại với món đồ.' });
    } catch (error) {
      next(error);
    }
  };

  public remove: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const { itemId } = toyBoxItemParamsSchema.parse(req.params);
      await this.service.remove(userId, itemId);
      res.status(200).json({ success: true, data: null, message: 'Đã bỏ món đồ khỏi Tủ đồ chơi.' });
    } catch (error) {
      next(error);
    }
  };
}
