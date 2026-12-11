import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  EMPTY_ROWS,
  editKey,
  pendingEdits,
  rowsReducer,
  type RowsState,
} from '@/lib/tracker/edit-state';
import type { RowsFailure } from '@/lib/tracker/messages';
import type { EditField } from '@/lib/tracker/sheet-grid';
import { requestRowEdit, requestRows } from '@/lib/tracker/store';

const STALE_AFTER_MS = 30_000;

export type RowsLoad =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly readAt: number; readonly refreshFailed: boolean }
  | { readonly kind: 'failed'; readonly reason: RowsFailure };

export type RowsSession = {
  readonly state: RowsState;
  readonly load: RowsLoad;
  readonly refreshing: boolean;
  readonly refresh: () => void;
  readonly change: (rowKey: string, field: EditField, value: string, seen?: string) => void;
  readonly retry: (rowKey: string, field: EditField) => void;
  readonly keepMine: (rowKey: string, field: EditField) => void;
  readonly discard: (rowKey: string, field: EditField) => void;
};

export function warnBeforeLeaving(): () => void {
  const warn = (event: BeforeUnloadEvent): void => {
    event.preventDefault();
  };
  window.addEventListener('beforeunload', warn);
  return () => {
    window.removeEventListener('beforeunload', warn);
  };
}

export function useTrackerRows(
  enabled: boolean,
  jobsAdded: number,
  signInExpired: boolean,
): RowsSession {
  const [state, dispatch] = useReducer(rowsReducer, EMPTY_ROWS);
  const [load, setLoad] = useState<RowsLoad>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const sending = useRef(new Set<string>());
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const run = useCallback((): void => {
    latest.current += 1;
    const mine = latest.current;
    const settle = (next: (previous: RowsLoad) => RowsLoad): void => {
      if (mine === latest.current) {
        setRefreshing(false);
        setLoad(next);
      }
    };
    void requestRows().then(
      (reply) => {
        if (mine !== latest.current) {
          return;
        }
        if (reply.status === 'done') {
          dispatch({ type: 'loaded', rows: reply.rows, editable: reply.editable });
          settle(() => ({ kind: 'ready', readAt: reply.readAt, refreshFailed: false }));
        } else {
          settle((previous) =>
            previous.kind === 'ready'
              ? { ...previous, refreshFailed: true }
              : { kind: 'failed', reason: reply.reason },
          );
        }
      },
      () => {
        settle((previous) =>
          previous.kind === 'ready'
            ? { ...previous, refreshFailed: true }
            : { kind: 'failed', reason: 'error' },
        );
      },
    );
  }, []);
  const refresh = useCallback((): void => {
    setRefreshing(true);
    run();
  }, [run]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    run();
    const onVisible = (): void => {
      const current = loadRef.current;
      if (
        document.visibilityState === 'visible' &&
        (current.kind !== 'ready' || Date.now() - current.readAt > STALE_AFTER_MS)
      ) {
        refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current += 1;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, signInExpired, run, refresh]);

  const unsaved = pendingEdits(state).length > 0;
  useEffect(() => (unsaved ? warnBeforeLeaving() : undefined), [unsaved]);

  const lastAdded = useRef(jobsAdded);
  useEffect(() => {
    if (lastAdded.current !== jobsAdded) {
      lastAdded.current = jobsAdded;
      if (enabled) {
        run();
      }
    }
  }, [enabled, jobsAdded, run]);

  useEffect(() => {
    for (const edit of pendingEdits(state)) {
      const id = editKey(edit.rowKey, edit.field);
      const row = state.rows.find((candidate) => candidate.key === edit.rowKey);
      if (edit.phase !== 'dirty' || row === undefined || sending.current.has(id)) {
        continue;
      }
      sending.current.add(id);
      dispatch({ type: 'sending', rowKey: edit.rowKey, field: edit.field });
      const target = { rowKey: edit.rowKey, field: edit.field };
      void requestRowEdit({
        identity: row.identity,
        field: edit.field,
        expected: edit.base,
        value: edit.draft,
      }).then(
        (reply) => {
          sending.current.delete(id);
          if (reply.status === 'done') {
            dispatch({
              type: 'saved',
              ...target,
              value: reply.value,
              lastUpdate: reply.lastUpdate,
            });
            return;
          }
          if (reply.status === 'conflict') {
            dispatch({ type: 'conflicted', ...target, theirs: reply.current });
            return;
          }
          dispatch({ type: 'failed', ...target, problem: reply.reason });
          if (reply.status === 'refused') {
            refresh();
          }
        },
        () => {
          sending.current.delete(id);
          dispatch({ type: 'failed', ...target, problem: 'error' });
        },
      );
    }
  }, [state, refresh]);

  return {
    state,
    load,
    refreshing,
    refresh,
    change: (rowKey, field, value, seen) => {
      dispatch({ type: 'changed', rowKey, field, value, seen });
    },
    retry: (rowKey, field) => {
      dispatch({ type: 'retried', rowKey, field });
    },
    keepMine: (rowKey, field) => {
      dispatch({ type: 'kept-mine', rowKey, field });
    },
    discard: (rowKey, field) => {
      dispatch({ type: 'discarded', rowKey, field });
    },
  };
}
