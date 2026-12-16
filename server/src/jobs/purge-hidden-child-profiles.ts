// One-off: `npm run db:purge-hidden-child-profiles` deletes for good the child profiles that users
// deleted while the app only hid them (UC37, DEF-ST-115). This cannot be undone. Safe to run again.
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { env } from '../config/env.js';
import { ChildProfileService } from '../services/child-profile.service.js';

const run = async (): Promise<void> => {
  await connectDatabase(env.mongoDbUri);
  try {
    const deleted = await new ChildProfileService().purgeHidden();
    console.info('Hidden child profiles deleted:', deleted);
  } finally {
    await disconnectDatabase();
  }
};

run().catch((error: unknown) => {
  console.error('Hidden child profile purge failed.', error);
  process.exit(1);
});
