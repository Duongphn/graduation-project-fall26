import type { Request, Response } from 'express';

import type { AdminDashboardService } from '../services/admin-dashboard.service.js';
import { sendSuccess } from '../utils/response.js';

export class AdminDashboardController {
  public constructor(private readonly service: AdminDashboardService) {}

  // GET /api/v1/admin/dashboard
  public summary = async (_request: Request, response: Response): Promise<void> => {
    sendSuccess(response, await this.service.summary());
  };
}
