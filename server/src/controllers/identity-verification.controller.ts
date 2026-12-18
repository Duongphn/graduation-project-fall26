import type { RequestHandler } from 'express';
import { AppError } from '../utils/app-error.js';
import type { IdentityVerificationService } from '../services/identity-verification.service.js';
import type { IdentityVerificationFiles } from '../interfaces/identity-verification.ports.js';

export class IdentityVerificationController {
  public constructor(private readonly service: IdentityVerificationService) {}

  public submit: RequestHandler = async (req, res, next) => {
    try {
      if (!req.auth?.userId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      if (
        !files ||
        !files.frontImage?.[0] ||
        !files.backImage?.[0] ||
        !files.selfie?.[0]
      ) {
        throw new AppError(
          400,
          'MISSING_REQUIRED_IMAGE',
          'frontImage, backImage, and selfie are required files.',
        );
      }

      const submissionFiles: IdentityVerificationFiles = {
        frontImage: {
          buffer: files.frontImage[0].buffer,
          mimetype: files.frontImage[0].mimetype,
          originalname: files.frontImage[0].originalname,
          size: files.frontImage[0].size,
        },
        backImage: {
          buffer: files.backImage[0].buffer,
          mimetype: files.backImage[0].mimetype,
          originalname: files.backImage[0].originalname,
          size: files.backImage[0].size,
        },
        selfie: {
          buffer: files.selfie[0].buffer,
          mimetype: files.selfie[0].mimetype,
          originalname: files.selfie[0].originalname,
          size: files.selfie[0].size,
        },
      };

      const receipt = await this.service.submit(req.auth.userId, req.body, submissionFiles);
      res.status(201).json({ success: true, data: receipt });
    } catch (error) {
      next(error);
    }
  };

  public getLatest: RequestHandler = async (req, res, next) => {
    try {
      if (!req.auth?.userId) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }

      const data = await this.service.getLatest(req.auth.userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}
