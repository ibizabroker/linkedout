import { describe, expect, test } from 'bun:test';
import {
  EMPTY_ROWS,
  editKey,
  rowsReducer,
  shownValue,
  type RowsEvent,
  type RowsState,
} from './edit-state.ts';
import { jobRow } from './test-rows.ts';

const a = jobRow({ jobId: '1' });
const b = jobRow({ jobId: '2' });

function run(...events: RowsEvent[]): RowsState {
  return events.reduce(rowsReducer, EMPTY_ROWS);
}

const loaded: RowsEvent = { type: 'loaded', rows: [a, b], editable: ['Status', 'Notes'] };
const typed = (value: string): RowsEvent => ({
  type: 'changed',
  rowKey: a.key,
  field: 'Notes',
  value,
});

describe('editing state', () => {
  test('a change shows at once and is pending until it is sent', () => {
    const state = run(loaded, typed('call on monday'));
    expect(shownValue(state, a, 'Notes')).toBe('call on monday');
    expect(state.edits[editKey(a.key, 'Notes')]?.phase).toBe('dirty');
    expect(shownValue(state, b, 'Notes')).toBe('');
  });

  test('changing back to the saved value cancels the edit', () => {
    expect(Object.keys(run(loaded, typed('x'), typed('')).edits).length).toBe(0);
  });

  test('a row that cannot be edited ignores changes', () => {
    const locked = jobRow({ jobId: '3', editable: false });
    const state = run(
      { type: 'loaded', rows: [locked], editable: ['Notes'] },
      {
        type: 'changed',
        rowKey: locked.key,
        field: 'Notes',
        value: 'x',
      },
    );
    expect(Object.keys(state.edits).length).toBe(0);
  });

  test('a save writes the value into the row and clears the edit', () => {
    const state = run(
      loaded,
      typed('x'),
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      {
        type: 'saved',
        rowKey: a.key,
        field: 'Notes',
        value: 'x',
        lastUpdate: '2026-02-01',
      },
    );
    expect(state.rows[0]?.notes).toBe('x');
    expect(state.rows[0]?.lastUpdate).toBe('2026-02-01');
    expect(Object.keys(state.edits).length).toBe(0);
  });

  test('typing while a save is in flight is kept and sent next against the saved value', () => {
    const state = run(
      loaded,
      typed('one'),
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      typed('one two'),
      { type: 'saved', rowKey: a.key, field: 'Notes', value: 'one', lastUpdate: undefined },
    );
    const edit = state.edits[editKey(a.key, 'Notes')];
    expect(edit?.phase).toBe('dirty');
    expect(edit?.base).toBe('one');
    expect(edit?.draft).toBe('one two');
  });

  test('a failed save keeps what was typed and can be retried', () => {
    const failed = run(
      loaded,
      typed('keep me'),
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      {
        type: 'failed',
        rowKey: a.key,
        field: 'Notes',
        problem: 'error',
      },
    );
    expect(shownValue(failed, a, 'Notes')).toBe('keep me');
    expect(failed.edits[editKey(a.key, 'Notes')]?.phase).toBe('failed');
    const retried = rowsReducer(failed, { type: 'retried', rowKey: a.key, field: 'Notes' });
    expect(retried.edits[editKey(a.key, 'Notes')]?.phase).toBe('dirty');
  });

  test('discarding a failed edit shows the sheet value again', () => {
    const state = run(
      loaded,
      typed('x'),
      { type: 'failed', rowKey: a.key, field: 'Notes', problem: 'error' },
      {
        type: 'discarded',
        rowKey: a.key,
        field: 'Notes',
      },
    );
    expect(shownValue(state, a, 'Notes')).toBe('');
  });
});

describe('refreshing while editing', () => {
  test('a refresh does not overwrite a pending edit', () => {
    const state = run(loaded, typed('mine'), { type: 'loaded', rows: [a, b], editable: ['Notes'] });
    expect(shownValue(state, a, 'Notes')).toBe('mine');
    expect(state.edits[editKey(a.key, 'Notes')]?.phase).toBe('dirty');
  });

  test('a refresh that finds a different sheet value turns the edit into a conflict', () => {
    const changed = { ...a, notes: 'edited in the sheet' };
    const state = run(loaded, typed('mine'), {
      type: 'loaded',
      rows: [changed, b],
      editable: ['Notes'],
    });
    const edit = state.edits[editKey(a.key, 'Notes')];
    expect(edit?.phase).toBe('conflict');
    expect(edit?.theirs).toBe('edited in the sheet');
    expect(edit?.draft).toBe('mine');
  });

  test('a refresh that already holds the typed value ends the edit', () => {
    const same = { ...a, notes: 'mine' };
    const state = run(loaded, typed('mine'), {
      type: 'loaded',
      rows: [same, b],
      editable: ['Notes'],
    });
    expect(Object.keys(state.edits).length).toBe(0);
  });

  test('an edit in flight is left alone by a refresh', () => {
    const changed = { ...a, notes: 'other' };
    const state = run(
      loaded,
      typed('mine'),
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      {
        type: 'loaded',
        rows: [changed, b],
        editable: ['Notes'],
      },
    );
    expect(state.edits[editKey(a.key, 'Notes')]?.phase).toBe('saving');
  });

  test('a row deleted in the sheet stays visible with its unsaved edit', () => {
    const state = run(loaded, typed('mine'), { type: 'loaded', rows: [b], editable: ['Notes'] });
    expect(state.rows.map((row) => row.key)).toContain(a.key);
    expect(state.gone).toEqual([a.key]);
    expect(state.edits[editKey(a.key, 'Notes')]?.phase).toBe('failed');
    expect(state.edits[editKey(a.key, 'Notes')]?.problem).toBe('gone');
    const dropped = rowsReducer(state, { type: 'discarded', rowKey: a.key, field: 'Notes' });
    expect(dropped.rows.map((row) => row.key)).toEqual([b.key]);
  });

  test('keeping my value after a conflict re-bases on the sheet value and sends again', () => {
    const changed = { ...a, notes: 'theirs' };
    const conflict = run(loaded, typed('mine'), {
      type: 'loaded',
      rows: [changed, b],
      editable: ['Notes'],
    });
    const kept = rowsReducer(conflict, { type: 'kept-mine', rowKey: a.key, field: 'Notes' });
    const edit = kept.edits[editKey(a.key, 'Notes')];
    expect([edit?.phase, edit?.base, edit?.draft]).toEqual(['dirty', 'theirs', 'mine']);
  });

  test('using the sheet value after a conflict drops my edit', () => {
    const changed = { ...a, notes: 'theirs' };
    const conflict = run(loaded, typed('mine'), {
      type: 'loaded',
      rows: [changed, b],
      editable: ['Notes'],
    });
    const dropped = rowsReducer(conflict, { type: 'discarded', rowKey: a.key, field: 'Notes' });
    expect(shownValue(dropped, changed, 'Notes')).toBe('theirs');
  });

  test('a conflict reply from the background surfaces the sheet value', () => {
    const state = run(
      loaded,
      typed('mine'),
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      {
        type: 'conflicted',
        rowKey: a.key,
        field: 'Notes',
        theirs: 'theirs',
      },
    );
    expect(state.edits[editKey(a.key, 'Notes')]?.phase).toBe('conflict');
    expect(state.edits[editKey(a.key, 'Notes')]?.theirs).toBe('theirs');
  });
});

test('an edit started before a refresh is checked against the value it started from', () => {
  const fresh = (notes: string): RowsEvent => ({
    type: 'loaded',
    rows: [jobRow({ jobId: '1', notes })],
    editable: ['Status', 'Notes'],
  });
  const state = run(fresh('first'), fresh('typed in the sheet'), {
    type: 'changed',
    rowKey: a.key,
    field: 'Notes',
    value: 'mine',
    seen: 'first',
  });
  const edit = state.edits[editKey(a.key, 'Notes')];
  expect(edit?.base).toBe('first');
  expect(edit?.draft).toBe('mine');
});
