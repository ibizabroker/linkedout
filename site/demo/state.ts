import {
  emptyBlocklist,
  isBlocked,
  withBlocked,
  withoutBlocked,
  serializeBlocklist,
  type Blocklist,
} from '@/lib/block/domain';
import { offLimit, serializeLimit, type ApplicantLimit } from '@/lib/hide/applicants';
import { offPosted, serializePosted, type PostedLimit } from '@/lib/hide/posted-date';
import {
  emptyHideSet,
  hasKind,
  hideRules,
  jobsListReport,
  serializeHideSet,
  shouldMarkHidden,
  type HideKind,
  type HideSet,
  type PageReport,
} from '@/lib/hide/domain';
import { serializeStats, withTime } from '@/lib/stats/cache';
import { COLUMNS, STATUSES, columnIndex, type Status } from '@/lib/tracker/columns';
import {
  serializeTracker,
  sheetFromId,
  summarizeSync,
  type Connection,
  type SyncSummary,
} from '@/lib/tracker/domain';
import type { JobFacts } from '@/lib/tracker/job-facts';
import {
  delivered,
  emptySync,
  forNewSheet,
  isKnown,
  serializeOutbox,
  serializeWritten,
  type SyncState,
} from '@/lib/tracker/outbox';
import { buildRow, type SheetRow } from '@/lib/tracker/row';
import { demoHistory } from './history';
import { DEMO_JOBS, type DemoJob } from './jobs';

export const DEMO_SPREADSHEET_ID = 'demo';
const DEMO_NOW = 1_800_000_000_000;

export type DemoTab = 'jobs' | 'settings' | 'sheet';

export type SheetEntry = {
  readonly jobId: string;
  readonly row: SheetRow;
};

export type DemoState = {
  readonly tab: DemoTab;
  readonly openedTabs: readonly DemoTab[];
  readonly switched: boolean;
  readonly hideSet: HideSet;
  readonly limit: ApplicantLimit;
  readonly preview: ApplicantLimit | undefined;
  readonly posted: PostedLimit;
  readonly postedPreview: PostedLimit | undefined;
  readonly blocklist: Blocklist;
  readonly connection: Connection | null;
  readonly sync: SyncState;
  readonly authExpired: boolean;
  readonly stats: StatsRead | null;
  readonly applied: readonly string[];
  readonly rows: readonly SheetEntry[];
};

export type StatsRead = {
  readonly times: readonly number[];
  readonly readAt: number;
};

export type JobView = DemoJob & { readonly blocked: boolean; readonly hidden: boolean };

export type TallySegment = {
  readonly count: number;
  readonly cleared: boolean;
};

export type Tally = {
  readonly total: number;
  readonly visible: number;
  readonly applied: TallySegment;
  readonly viewed: TallySegment;
  readonly saved: TallySegment;
  readonly reposted: TallySegment;
  readonly agencies: TallySegment;
  readonly overLimit: TallySegment;
  readonly tooOld: TallySegment;
};

export function initialState(): DemoState {
  return {
    tab: 'jobs',
    openedTabs: ['jobs'],
    switched: false,
    hideSet: emptyHideSet(),
    limit: offLimit(),
    preview: undefined,
    posted: offPosted(),
    postedPreview: undefined,
    blocklist: emptyBlocklist(),
    connection: null,
    sync: emptySync(),
    authExpired: false,
    stats: null,
    applied: DEMO_JOBS.filter((job) => job.applied).map((job) => job.id),
    rows: [],
  };
}

export function jobViews(state: DemoState): readonly JobView[] {
  const rules = hideRules(
    { status: 'ready', set: state.hideSet },
    { status: 'ready', list: state.blocklist },
    { status: 'ready', limit: state.preview ?? state.limit },
    { status: 'ready', limit: state.postedPreview ?? state.posted },
  );
  return DEMO_JOBS.map((base) => {
    const applied = state.applied.includes(base.id);
    const job = { ...base, applied };
    const hidden = shouldMarkHidden(
      true,
      rules,
      {
        badges: {
          applied,
          viewed: job.viewed,
          saved: job.saved,
          reposted: job.reposted,
        },
        company: job.company,
        applicants: job.applicants,
        postedAt: postedAtOf(job),
      },
      DEMO_NOW,
    );
    return { ...job, hidden, blocked: isBlocked(state.blocklist, job.company) };
  });
}

export function pageReport(state: DemoState): PageReport {
  return jobsListReport(jobViews(state).filter((job) => job.hidden).length);
}

export function tally(state: DemoState): Tally {
  const views = jobViews(state);
  const segment = (members: readonly JobView[], cleared: boolean): TallySegment => ({
    count: members.length,
    cleared: members.length > 0 && cleared,
  });
  const badge = (kind: HideKind, members: readonly JobView[]): TallySegment =>
    segment(members, hasKind(state.hideSet, kind));
  const agencies = views.filter((job) => job.agency);
  const overLimit = overLimitJobs(state).length;
  const tooOld = tooOldJobs(state).length;
  return {
    total: views.length,
    visible: views.filter((job) => !job.hidden).length,
    applied: badge(
      'applied',
      views.filter((job) => job.applied),
    ),
    viewed: badge(
      'viewed',
      views.filter((job) => job.viewed),
    ),
    saved: badge(
      'saved',
      views.filter((job) => job.saved),
    ),
    reposted: badge(
      'reposted',
      views.filter((job) => job.reposted),
    ),
    agencies: segment(
      agencies,
      agencies.every((job) => job.blocked),
    ),
    overLimit: { count: overLimit, cleared: overLimit > 0 },
    tooOld: { count: tooOld, cleared: tooOld > 0 },
  };
}

function overLimitJobs(state: DemoState): readonly DemoJob[] {
  const rules = hideRules(
    { status: 'ready', set: emptyHideSet() },
    { status: 'ready', list: emptyBlocklist() },
    { status: 'ready', limit: state.preview ?? state.limit },
    { status: 'ready', limit: offPosted() },
  );
  return DEMO_JOBS.filter((job) =>
    shouldMarkHidden(true, rules, {
      badges: { applied: false, viewed: false, saved: false, reposted: false },
      company: job.company,
      applicants: job.applicants,
    }),
  );
}

function tooOldJobs(state: DemoState): readonly DemoJob[] {
  const rules = hideRules(
    { status: 'ready', set: emptyHideSet() },
    { status: 'ready', list: emptyBlocklist() },
    { status: 'ready', limit: offLimit() },
    { status: 'ready', limit: state.postedPreview ?? state.posted },
  );
  return DEMO_JOBS.filter((job) =>
    shouldMarkHidden(
      true,
      rules,
      {
        badges: { applied: false, viewed: false, saved: false, reposted: false },
        company: job.company,
        postedAt: postedAtOf(job),
      },
      DEMO_NOW,
    ),
  );
}

function postedAtOf(job: DemoJob): number | undefined {
  return job.postedAgeMs === undefined ? undefined : DEMO_NOW - job.postedAgeMs;
}

export function trackedSummary(state: DemoState): SyncSummary {
  return summarizeSync(state.sync, state.authExpired);
}

export function storageOf(state: DemoState): Record<string, unknown> {
  const stored: Record<string, unknown> = {
    'hide-set': serializeHideSet(state.hideSet),
    'applicant-limit': serializeLimit(state.limit),
    'posted-limit': serializePosted(state.posted),
    blocklist: serializeBlocklist(state.blocklist),
    tracker: serializeTracker(state.connection),
    'tracker-written': serializeWritten(state.sync),
    'tracker-outbox': serializeOutbox(state.sync),
  };
  if (state.authExpired) {
    stored['tracker-auth-expired'] = true;
  }
  if (state.stats !== null) {
    stored.stats = serializeStats(state.stats.times, state.stats.readAt);
  }
  return stored;
}

export function withTab(state: DemoState, tab: DemoTab): DemoState {
  const openedTabs = state.openedTabs.includes(tab) ? state.openedTabs : [...state.openedTabs, tab];
  return { ...state, tab, openedTabs };
}

export function withHideSet(state: DemoState, hideSet: HideSet): DemoState {
  return { ...state, hideSet, switched: true };
}

export function withLimit(state: DemoState, limit: ApplicantLimit): DemoState {
  return { ...state, limit, preview: undefined, switched: true };
}

export function withPosted(state: DemoState, posted: PostedLimit): DemoState {
  return { ...state, posted, postedPreview: undefined, switched: true };
}

export function withPostedPreview(
  state: DemoState,
  postedPreview: PostedLimit | undefined,
): DemoState {
  return { ...state, postedPreview };
}

export function withPreview(state: DemoState, preview: ApplicantLimit | undefined): DemoState {
  return { ...state, preview };
}

export function withBlock(state: DemoState, name: string, now: number): DemoState {
  return { ...state, blocklist: withBlocked(state.blocklist, name, now) };
}

export function withUnblock(state: DemoState, name: string): DemoState {
  return { ...state, blocklist: withoutBlocked(state.blocklist, name) };
}

export function withConnection(state: DemoState, now: number): DemoState {
  return {
    ...state,
    connection: { sheet: sheetFromId(DEMO_SPREADSHEET_ID), connectedAt: now },
    authExpired: false,
    stats: { times: demoHistory(now), readAt: now },
  };
}

export function withoutConnection(state: DemoState): DemoState {
  return { ...state, connection: null, sync: emptySync(), authExpired: false, stats: null };
}

export function withRenewedSignIn(state: DemoState): DemoState {
  return { ...state, authExpired: false };
}

export function withNewSheet(state: DemoState, now: number): DemoState {
  return state.connection === null
    ? state
    : { ...state, sync: forNewSheet(state.sync), stats: { times: [], readAt: now } };
}

export function withApplication(state: DemoState, jobId: string, now: number): DemoState {
  const job = DEMO_JOBS.find((candidate) => candidate.id === jobId);
  if (job === undefined || state.applied.includes(jobId)) {
    return state;
  }
  const applied = [...state.applied, jobId];
  if (state.connection === null || isKnown(state.sync, jobId)) {
    return { ...state, applied };
  }
  return {
    ...state,
    applied,
    sync: delivered(state.sync, jobId),
    stats:
      state.stats === null
        ? null
        : { times: withTime(state.stats.times, now), readAt: state.stats.readAt },
    rows: [...state.rows, { jobId, row: buildRow(factsOf(job, now), now, 0) }],
  };
}

export function withRowCell(
  state: DemoState,
  jobId: string,
  column: 'Status' | 'Notes',
  value: string,
): DemoState {
  const at = columnIndex(column);
  return {
    ...state,
    rows: state.rows.map((entry) =>
      entry.jobId === jobId
        ? { ...entry, row: entry.row.map((cell, index) => (index === at ? value : cell)) }
        : entry,
    ),
  };
}

export function withRowStatus(state: DemoState, jobId: string, status: Status): DemoState {
  return STATUSES.includes(status) ? withRowCell(state, jobId, 'Status', status) : state;
}

export const SHEET_COLUMNS = COLUMNS;

function factsOf(job: DemoJob, now: number): JobFacts {
  return {
    jobId: job.id,
    applied: true,
    appliedAt: now,
    onsiteApply: job.easyApply,
    title: job.title,
    company: job.company,
    location: job.location,
    workplace: job.workplace,
    reposted: job.reposted,
    applicants: job.applicants,
  };
}
