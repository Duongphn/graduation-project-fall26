import type { RequestHandler } from 'express';

import type { ChildProfileService } from '../services/child-profile.service.js';
import { AppError } from '../utils/app-error.js';
import {
  childProfileIdParamsSchema,
  createChildProfileSchema,
  updateChildProfileSchema,
} from '../validations/child-profile.validation.js';

const actorId = (auth: { userId?: string } | undefined): string => {
  if (!auth?.userId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  }
  return auth.userId;
};

/** /users/child-profiles: quản lý hồ sơ trẻ em của người đang đăng nhập */
export class ChildProfileController {
  public constructor(private readonly service: ChildProfileService) {}

  public list: RequestHandler = async (req, res, next) => {
    try {
      const data = await this.service.list(actorId(req.auth));
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  public create: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const data = await this.service.create(userId, createChildProfileSchema.parse(req.body));
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  public update: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const { childId } = childProfileIdParamsSchema.parse(req.params);
      const data = await this.service.update(
        userId,
        childId,
        updateChildProfileSchema.parse(req.body),
      );
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  public remove: RequestHandler = async (req, res, next) => {
    try {
      const userId = actorId(req.auth);
      const { childId } = childProfileIdParamsSchema.parse(req.params);
      await this.service.remove(userId, childId);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };
}
