import type { NextFunction, Request, Response } from 'express';
import type { RentalDamageAssessmentService } from '../services/rental-damage-assessment.service.js';

export class RentalDamageAssessmentController {
  public constructor(private readonly service: RentalDamageAssessmentService) {}

  public assess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.assess(req.auth!, req.params.id as string);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}
