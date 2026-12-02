import mongoose, { type Model, Schema } from 'mongoose';

// A toy a user saved to their wishlist ("Danh sách yêu thích"). One document per (user, toy);
// saving twice does nothing. The toy's own data is read from the catalog when listing.
export interface IFavorite {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  toyId: mongoose.Types.ObjectId;
  createdAt: Date;
}

const favoriteSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    toyId: { type: Schema.Types.ObjectId, ref: 'Toy', required: true },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: false } },
);

favoriteSchema.index({ userId: 1, toyId: 1 }, { unique: true });
favoriteSchema.index({ userId: 1, createdAt: -1 });

export const Favorite: Model<IFavorite> =
  (mongoose.models.Favorite as Model<IFavorite>) || mongoose.model<IFavorite>('Favorite', favoriteSchema);

export default Favorite;
