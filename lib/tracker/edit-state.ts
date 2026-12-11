import type { EditFailure, EditRefusal } from './messages.ts';
import type { EditField, TrackerRow } from './sheet-grid.ts';

export type SaveProblem = EditRefusal | EditFailure | 'gone';

export type CellEdit = {
  readonly rowKey: string;
  readonly field: EditField;
  readonly draft: string;
  readonly base: string;
  readonly phase: 'dirty' | 'saving' | 'failed' | 'conflict';
  readonly sent: string | undefined;
  readonly problem: SaveProblem | undefined;
  readonly theirs: string | undefined;
};

export type RowsState = {
  readonly rows: readonly TrackerRow[];
  readonly editable: readonly EditField[];
  readonly edits: Readonly<Record<string, CellEdit>>;
  readonly gone: readonly string[];
};

export type RowsEvent =
  | {
      readonly type: 'loaded';
      readonly rows: readonly TrackerRow[];
      readonly editable: readonly EditField[];
    }
  | {
      readonly type: 'changed';
      readonly rowKey: string;
      readonly field: EditField;
      readonly value: string;
      readonly seen?: string;
    }
  | { readonly type: 'sending'; readonly rowKey: string; readonly field: EditField }
  | {
      readonly type: 'saved';
      readonly rowKey: string;
      readonly field: EditField;
      readonly value: string;
      readonly lastUpdate: string | undefined;
    }
  | {
      readonly type: 'failed';
      readonly rowKey: string;
      readonly field: EditField;
      readonly problem: SaveProblem;
    }
  | {
      readonly type: 'conflicted';
      readonly rowKey: string;
      readonly field: EditField;
      readonly theirs: string;
    }
  | { readonly type: 'retried'; readonly rowKey: string; readonly field: EditField }
  | { readonly type: 'kept-mine'; readonly rowKey: string; readonly field: EditField }
  | { readonly type: 'discarded'; readonly rowKey: string; readonly field: EditField };

export const EMPTY_ROWS: RowsState = { rows: [], editable: [], edits: {}, gone: [] };

export function editKey(rowKey: string, field: EditField): string {
  return `${field}\u0000${rowKey}`;
}

export function fieldValue(row: TrackerRow, field: EditField): string {
  return field === 'Status' ? row.status : row.notes;
}

function withField(row: TrackerRow, field: EditField, value: string): TrackerRow {
  return field === 'Status' ? { ...row, status: value } : { ...row, notes: value };
}

export function shownValue(state: RowsState, row: TrackerRow, field: EditField): string {
  return state.edits[editKey(row.key, field)]?.draft ?? fieldValue(row, field);
}

export function pendingEdits(state: RowsState): readonly CellEdit[] {
  return Object.values(state.edits);
}

function setEdit(state: RowsState, edit: CellEdit): RowsState {
  return { ...state, edits: { ...state.edits, [editKey(edit.rowKey, edit.field)]: edit } };
}

function dropEdit(state: RowsState, rowKey: string, field: EditField): RowsState {
  const { [editKey(rowKey, field)]: _removed, ...edits } = state.edits;
  return { ...state, edits };
}

function reconcile(state: RowsState, fresh: readonly TrackerRow[]): RowsState {
  const byKey = new Map(fresh.map((row) => [row.key, row]));
  const stale = new Map(state.rows.map((row) => [row.key, row]));
  const kept: TrackerRow[] = [];
  const gone: string[] = [];
  let next: RowsState = { ...state, rows: fresh, gone: [] };
  for (const edit of Object.values(state.edits)) {
    const row = byKey.get(edit.rowKey);
    if (row === undefined) {
      const old = stale.get(edit.rowKey);
      if (old !== undefined && !gone.includes(edit.rowKey)) {
        kept.push({ ...old, editable: false });
        gone.push(edit.rowKey);
      }
      if (edit.phase !== 'saving') {
        next = setEdit(next, { ...edit, phase: 'failed', problem: 'gone', sent: undefined });
      }
      continue;
    }
    const current = fieldValue(row, edit.field);
    if (edit.phase === 'saving' || current === edit.base) {
      continue;
    }
    next =
      current === edit.draft
        ? dropEdit(next, edit.rowKey, edit.field)
        : setEdit(next, { ...edit, phase: 'conflict', theirs: current, problem: undefined });
  }
  return { ...next, rows: [...fresh, ...kept], gone };
}

export function rowsReducer(state: RowsState, event: RowsEvent): RowsState {
  switch (event.type) {
    case 'loaded':
      return reconcile({ ...state, editable: event.editable }, event.rows);
    case 'changed': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      if (existing !== undefined) {
        if (existing.phase === 'saving' || existing.phase === 'conflict') {
          return setEdit(state, { ...existing, draft: event.value });
        }
        return event.value === existing.base
          ? dropEdit(state, event.rowKey, event.field)
          : setEdit(state, { ...existing, draft: event.value, phase: 'dirty', problem: undefined });
      }
      const row = state.rows.find((candidate) => candidate.key === event.rowKey);
      if (row === undefined || !row.editable || fieldValue(row, event.field) === event.value) {
        return state;
      }
      return setEdit(state, {
        rowKey: event.rowKey,
        field: event.field,
        draft: event.value,
        base: event.seen ?? fieldValue(row, event.field),
        phase: 'dirty',
        sent: undefined,
        problem: undefined,
        theirs: undefined,
      });
    }
    case 'sending': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      return existing === undefined
        ? state
        : setEdit(state, {
            ...existing,
            phase: 'saving',
            sent: existing.draft,
            problem: undefined,
          });
    }
    case 'saved': {
      const rows = state.rows.map((row) =>
        row.key === event.rowKey
          ? {
              ...withField(row, event.field, event.value),
              lastUpdate: event.lastUpdate ?? row.lastUpdate,
            }
          : row,
      );
      const existing = state.edits[editKey(event.rowKey, event.field)];
      const next = { ...state, rows };
      if (existing === undefined || existing.draft === event.value) {
        return dropEdit(next, event.rowKey, event.field);
      }
      return setEdit(next, {
        ...existing,
        base: event.value,
        phase: 'dirty',
        sent: undefined,
        problem: undefined,
      });
    }
    case 'failed': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      return existing === undefined
        ? state
        : setEdit(state, { ...existing, phase: 'failed', problem: event.problem, sent: undefined });
    }
    case 'conflicted': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      if (existing === undefined) {
        return state;
      }
      return event.theirs === existing.draft
        ? dropEdit(state, event.rowKey, event.field)
        : setEdit(state, {
            ...existing,
            phase: 'conflict',
            theirs: event.theirs,
            sent: undefined,
            problem: undefined,
          });
    }
    case 'retried': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      return existing === undefined || existing.phase !== 'failed' || existing.problem === 'gone'
        ? state
        : setEdit(state, { ...existing, phase: 'dirty', problem: undefined });
    }
    case 'kept-mine': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      return existing === undefined || existing.theirs === undefined
        ? state
        : setEdit(state, {
            ...existing,
            base: existing.theirs,
            theirs: undefined,
            phase: 'dirty',
          });
    }
    case 'discarded': {
      const existing = state.edits[editKey(event.rowKey, event.field)];
      if (existing === undefined || existing.phase === 'saving') {
        return state;
      }
      const taken =
        existing.theirs === undefined
          ? state
          : {
              ...state,
              rows: state.rows.map((row) =>
                row.key === event.rowKey ? withField(row, event.field, existing.theirs ?? '') : row,
              ),
            };
      const pruned = dropEdit(taken, event.rowKey, event.field);
      return {
        ...pruned,
        ...(pruned.gone.includes(event.rowKey) &&
        !Object.values(pruned.edits).some((edit) => edit.rowKey === event.rowKey)
          ? {
              rows: pruned.rows.filter((row) => row.key !== event.rowKey),
              gone: pruned.gone.filter((key) => key !== event.rowKey),
            }
          : {}),
      };
    }
    default:
      return unexpected(event);
  }
}

function unexpected(value: never): never {
  throw new Error(`Unexpected rows event: ${JSON.stringify(value)}`);
}
