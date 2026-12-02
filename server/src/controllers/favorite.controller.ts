import type { NextFunction, Request, Response } from 'express';
import type { FavoriteService } from '../services/favorite.service.js';

/** Mọi route chạy sau authenticate + requireActor nên req.auth.userId luôn có */
export class FavoriteController {
  public constructor(private readonly service: FavoriteService) {}

  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.list(req.auth!.userId!);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  public listIds = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.listIds(req.auth!.userId!);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  public add = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.add(req.auth!.userId!, req.params.toyId as string);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  public remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.remove(req.auth!.userId!, req.params.toyId as string);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };
}
