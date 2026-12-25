import request from 'supertest';
import type { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { authHeader } from './rental-fixtures.js';

/** An image as the browser gets it back from a signed TOY_PHOTO upload of `userId`. */
export const purchasePhotos = (userId: string, name = 'pack_1') => {
  const publicId = `toyflow/toys/${userId}/${name}`;
  const cloud = env.cloudinaryCloudName || 'demo';
  return [{ url: `https://res.cloudinary.com/${cloud}/image/upload/v1766600000/${publicId}.jpg`, publicId }];
};

/** UC14 step 3: the Buyer uploads receipt photos and marks the order Delivered. */
export const deliverPurchase = (app: ReturnType<typeof createApp>, orderId: string, buyerId: string) =>
  request(app)
    .post(`/api/v1/purchase-orders/${orderId}/deliver`)
    .set(authHeader(buyerId))
    .send({ photos: purchasePhotos(buyerId, 'receipt_1') });
