import {
  parseLimitDocument,
  parseStoredLimit,
  serializeLimit,
  type ApplicantLimit,
  type StoredLimitRead,
} from '@/lib/hide/applicants';
import { createSettingStore } from '@/lib/hide/setting-store';

const store = createSettingStore<
  ApplicantLimit,
  StoredLimitRead,
  ReturnType<typeof serializeLimit>
>({
  key: 'applicant-limit',
  replaceType: 'linkedout/applicant-limit/replace',
  rejection: 'Rejected applicant limit replace',
  parseStored: parseStoredLimit,
  parseDocument: parseLimitDocument,
  serialize: serializeLimit,
  unreadable: { status: 'unreadable' },
});

export const watchApplicantLimit = store.watch;
export const requestApplicantLimit = store.request;
export const startApplicantLimitOwner = store.startOwner;
