import type { Request, Response } from 'express';

import type { ToyConditionService } from '../services/toy-condition.service.js';
import { AppError } from '../utils/app-error.js';
import { validateToyImage } from '../utils/image-validation.js';
import { sendSuccess } from '../utils/response.js';

export class ToyConditionController {
  public constructor(private readonly service: ToyConditionService) {}

  public getStatus = (_req: Request, res: Response): void => {
    sendSuccess(res, { enabled: this.service.isEnabled });
  };

  public suggest = async (req: Request, res: Response): Promise<void> => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const file = files[0];
    if (!file || files.length > 1) {
      throw new AppError(400, 'INVALID_IMAGE_UPLOAD', 'Vui lòng gửi đúng một ảnh.');
    }
    const mimeType = validateToyImage(file.buffer, file.mimetype);
    sendSuccess(res, await this.service.suggest({ buffer: file.buffer, mimeType }));
  };
}
