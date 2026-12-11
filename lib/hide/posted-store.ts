import {
  parsePostedDocument,
  parseStoredPosted,
  serializePosted,
  type PostedLimit,
  type StoredPostedRead,
} from '@/lib/hide/posted-date';
import { createSettingStore } from '@/lib/hide/setting-store';

const store = createSettingStore<PostedLimit, StoredPostedRead, ReturnType<typeof serializePosted>>(
  {
    key: 'posted-limit',
    replaceType: 'linkedout/posted-limit/replace',
    rejection: 'Rejected posted limit replace',
    parseStored: parseStoredPosted,
    parseDocument: parsePostedDocument,
    serialize: serializePosted,
    unreadable: { status: 'unreadable' },
  },
);

export const watchPostedLimit = store.watch;
export const requestPostedLimit = store.request;
export const startPostedLimitOwner = store.startOwner;
