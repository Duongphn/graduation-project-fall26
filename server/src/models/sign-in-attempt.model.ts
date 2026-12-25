import mongoose, { type Model, Schema } from 'mongoose';

/**
 * Failed sign-ins with an identifier that has no account (GB-03, GB-04). They are counted like
 * those of a real account, so the answers never tell whether the account exists, and they are
 * stored so that a restart does not reset the count. The identifier is kept only as a keyed hash.
 */
export interface ISignInAttempt {
  /** HMAC-SHA256 (hex) of the normalized email or phone number */
  identifierHash: string;
  count: number;
  lockedUntil?: Date;
  expiresAt: Date;
}

const signInAttemptSchema = new Schema<ISignInAttempt>({
  identifierHash: { type: String, required: true },
  count: { type: Number, required: true, default: 0 },
  lockedUntil: { type: Date },
  expiresAt: { type: Date, required: true },
});

signInAttemptSchema.index({ identifierHash: 1 }, { unique: true, name: 'identifier_unique' });
signInAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'sign_in_attempt_ttl' });

export const SignInAttempt: Model<ISignInAttempt> =
  (mongoose.models.SignInAttempt as Model<ISignInAttempt>) ||
  mongoose.model<ISignInAttempt>('SignInAttempt', signInAttemptSchema);

export default SignInAttempt;
