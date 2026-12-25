import type { Types } from 'mongoose';

import { Review, type ReviewDirection } from '../models/review.model.js';
import { toRatingSummary, type RatingSummary } from '../services/review.mapper.js';

/** Ratings a user receives as an Owner or a Seller; the ones received as a Renter make the Trust Score. */
export const OWNER_RATING_DIRECTIONS: readonly ReviewDirection[] = [
  'RENTER_TO_OWNER',
  'BUYER_TO_SELLER',
];

/**
 * Average star rating (1 decimal) each user has received, by user id. A user without a rating is
 * not in the map. `directions` limits it to some kinds of review; all of them by default.
 */
export const findRatingsReceived = async (
  userIds: readonly Types.ObjectId[],
  directions?: readonly ReviewDirection[],
): Promise<Map<string, RatingSummary>> => {
  if (userIds.length === 0) return new Map();
  const rows = await Review.aggregate<{ _id: Types.ObjectId; sum: number; count: number }>([
    {
      $match: {
        revieweeId: { $in: [...userIds] },
        ...(directions ? { direction: { $in: [...directions] } } : {}),
      },
    },
    { $group: { _id: '$revieweeId', sum: { $sum: '$userRating' }, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), toRatingSummary(row)]));
};
