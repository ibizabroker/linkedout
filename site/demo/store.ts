import { parseLimitDocument, serializeLimit } from '@/lib/hide/applicants';
import { parseReplaceDocument, serializeHideSet } from '@/lib/hide/domain';
import { parsePostedDocument, serializePosted } from '@/lib/hide/posted-date';
import {
  parsePostedPreviewMessage,
  parsePreviewMessage,
  serializePageReport,
} from '@/lib/hide/page-report';
import type { Status } from '@/lib/tracker/columns';
import { serializeStats } from '@/lib/stats/cache';
import {
  parseRequest,
  type ActionReply,
  type EditReply,
  type RowsReply,
  type StatsReply,
  type TrackerRequest,
} from '@/lib/tracker/messages';
import { COLUMNS } from '@/lib/tracker/columns';
import {
  parseGrid,
  planEdit,
  toRows,
  editableFields,
  type RowEdit,
} from '@/lib/tracker/sheet-grid';
import {
  initialState,
  pageReport,
  storageOf,
  withApplication,
  withBlock,
  withConnection,
  withHideSet,
  withLimit,
  withPosted,
  withPostedPreview,
  withNewSheet,
  withPreview,
  withRenewedSignIn,
  withRowCell,
  withRowStatus,
  withTab,
  withUnblock,
  withoutConnection,
  type DemoState,
  type DemoTab,
} from './state';

const REPLACE_HIDE_SET = 'linkedout/hide-set/replace';
const REPLACE_LIMIT = 'linkedout/applicant-limit/replace';
const REPLACE_POSTED = 'linkedout/posted-limit/replace';
const BLOCK_COMPANY = 'linkedout/blocklist/block';
const UNBLOCK_COMPANY = 'linkedout/blocklist/unblock';

export const CONNECT_DELAY_MS = 800;

export type StorageChange = {
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
};

export type StorageChanges = Readonly<Record<string, StorageChange>>;

export type PageReportHandle = {
  readonly receive: (message: unknown) => void;
  readonly close: () => void;
};

export type DemoStore = {
  readonly getState: () => DemoState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly storage: () => Record<string, unknown>;
  readonly watchStorage: (listener: (changes: StorageChanges) => void) => () => void;
  readonly handleMessage: (message: unknown) => Promise<unknown> | undefined;
  readonly openPageReport: (send: (message: unknown) => void) => PageReportHandle;
  readonly apply: (jobId: string) => void;
  readonly setRowStatus: (jobId: string, status: Status) => void;
  readonly setTab: (tab: DemoTab) => void;
  readonly reset: () => void;
};

export type StoreOptions = {
  readonly connectDelayMs?: number;
  readonly now?: () => number;
};

export function createDemoStore(options: StoreOptions = {}): DemoStore {
  const connectDelayMs = options.connectDelayMs ?? CONNECT_DELAY_MS;
  const now = options.now ?? Date.now;
  let state = initialState();
  let epoch = 0;
  const subscribers = new Set<() => void>();
  const storageWatchers = new Set<(changes: StorageChanges) => void>();
  const reports = new Set<{ send: (message: unknown) => void; last: string | undefined }>();

  function commit(next: DemoState): void {
    if (next === state) {
      return;
    }
    const before = storageOf(state);
    const after = storageOf(next);
    state = next;
    for (const listener of [...subscribers]) {
      listener();
    }
    const changes = diff(before, after);
    if (Object.keys(changes).length > 0) {
      for (const watcher of [...storageWatchers]) {
        watcher(changes);
      }
    }
    for (const report of [...reports]) {
      publish(report);
    }
  }

  function publish(report: { send: (message: unknown) => void; last: string | undefined }): void {
    const message = serializePageReport(pageReport(state));
    const text = JSON.stringify(message);
    if (text !== report.last) {
      report.last = text;
      report.send(message);
    }
  }

  function sheetGrid(): ReturnType<typeof parseGrid> {
    return parseGrid({ values: [[...COLUMNS], ...state.rows.map((entry) => [...entry.row])] });
  }

  function rowsReply(): RowsReply {
    const grid = sheetGrid();
    if (state.connection === null) {
      return { status: 'failed', reason: 'missing' };
    }
    return grid === undefined
      ? { status: 'done', rows: [], editable: [], readAt: now() }
      : { status: 'done', rows: toRows(grid), editable: editableFields(grid), readAt: now() };
  }

  function editReply(edit: RowEdit): EditReply {
    const grid = sheetGrid();
    if (state.connection === null || grid === undefined) {
      return { status: 'failed', reason: 'missing' };
    }
    const plan = planEdit(grid, edit, 0);
    if (plan.kind === 'conflict') {
      return { status: 'conflict', current: plan.current };
    }
    if (plan.kind === 'refused') {
      return { status: 'refused', reason: plan.reason };
    }
    commit(withRowCell(state, edit.identity.jobId, edit.field, edit.value));
    return { status: 'done', value: edit.value, lastUpdate: undefined };
  }

  function handleTracker(request: TrackerRequest): Promise<unknown> {
    const startedIn = epoch;
    if (request.action === 'read-rows') {
      return Promise.resolve(rowsReply());
    }
    if (request.action === 'edit-row') {
      return Promise.resolve(editReply(request.edit));
    }
    switch (request.action) {
      case 'connect':
        return delay(connectDelayMs).then((): ActionReply => {
          if (epoch !== startedIn) {
            return { status: 'cancelled' };
          }
          if (state.connection === null) {
            commit(withConnection(state, now()));
          }
          return doneReply();
        });
      case 'disconnect':
        commit(withoutConnection(state));
        return Promise.resolve({ status: 'done', sheet: null });
      case 'reconnect':
        if (state.connection === null) {
          return Promise.resolve({ status: 'failed' });
        }
        commit(withRenewedSignIn(state));
        return Promise.resolve(doneReply());
      case 'recreate':
        if (state.connection === null) {
          return Promise.resolve({ status: 'failed' });
        }
        commit(withNewSheet(state, now()));
        return Promise.resolve(doneReply());
      case 'refresh-stats':
        return Promise.resolve(statsReply());
      default:
        return Promise.resolve({ status: 'ok' });
    }
  }

  function statsReply(): StatsReply {
    if (state.stats === null) {
      return { status: 'failed' };
    }
    return { status: 'done', stats: serializeStats(state.stats.times, state.stats.readAt) };
  }

  function doneReply(): ActionReply {
    return { status: 'done', sheet: state.connection?.sheet ?? null };
  }

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    storage: () => storageOf(state),
    watchStorage(listener) {
      storageWatchers.add(listener);
      return () => {
        storageWatchers.delete(listener);
      };
    },
    handleMessage(message) {
      if (!isRecord(message) || typeof message.type !== 'string') {
        return undefined;
      }
      switch (message.type) {
        case REPLACE_HIDE_SET: {
          const set = parseReplaceDocument(message.document);
          if (set === undefined) {
            return Promise.reject(new Error('Rejected hide set replace'));
          }
          commit(withHideSet(state, set));
          return Promise.resolve(serializeHideSet(set));
        }
        case REPLACE_LIMIT: {
          const limit = parseLimitDocument(message.document);
          if (limit === undefined) {
            return Promise.reject(new Error('Rejected applicant limit replace'));
          }
          commit(withLimit(state, limit));
          return Promise.resolve(serializeLimit(limit));
        }
        case REPLACE_POSTED: {
          const posted = parsePostedDocument(message.document);
          if (posted === undefined) {
            return Promise.reject(new Error('Rejected posted limit replace'));
          }
          commit(withPosted(state, posted));
          return Promise.resolve(serializePosted(posted));
        }
        case BLOCK_COMPANY:
        case UNBLOCK_COMPANY: {
          const name = message.name;
          if (typeof name !== 'string' || name.trim() === '') {
            return Promise.reject(new Error('Rejected blocklist change'));
          }
          commit(
            message.type === BLOCK_COMPANY
              ? withBlock(state, name, now())
              : withUnblock(state, name),
          );
          return Promise.resolve(true);
        }
        default: {
          const request = parseRequest(message);
          return request === undefined ? undefined : handleTracker(request);
        }
      }
    },
    openPageReport(send) {
      const report: { send: (message: unknown) => void; last: string | undefined } = {
        send,
        last: undefined,
      };
      reports.add(report);
      queueMicrotask(() => {
        if (reports.has(report)) {
          publish(report);
        }
      });
      return {
        receive(message) {
          const limit = parsePreviewMessage(message);
          if (limit !== undefined && reports.has(report)) {
            commit(withPreview(state, limit));
          }
          const posted = parsePostedPreviewMessage(message);
          if (posted !== undefined && reports.has(report)) {
            commit(withPostedPreview(state, posted));
          }
        },
        close() {
          if (reports.delete(report)) {
            if (state.preview !== undefined) {
              commit(withPreview(state, undefined));
            }
            if (state.postedPreview !== undefined) {
              commit(withPostedPreview(state, undefined));
            }
          }
        },
      };
    },
    apply(jobId) {
      commit(withApplication(state, jobId, now()));
    },
    setRowStatus(jobId, status) {
      commit(withRowStatus(state, jobId, status));
    },
    setTab(tab) {
      commit(withTab(state, tab));
    },
    reset() {
      epoch += 1;
      commit(initialState());
    },
  };
}

function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, StorageChange> {
  const changes: Record<string, StorageChange> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { oldValue: before[key], newValue: after[key] };
    }
  }
  return changes;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
