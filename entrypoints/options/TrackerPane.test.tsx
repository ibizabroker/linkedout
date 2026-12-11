import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { sheetFromId } from '@/lib/tracker/domain';
import {
  EMPTY_ROWS,
  rowsReducer,
  type RowsState,
} from '@/lib/tracker/edit-state';
import { jobRow } from '@/lib/tracker/test-rows';
import type { RowsLoad, RowsSession } from '@/lib/ui/tracker-rows';
import { NO_SYNC } from '@/lib/tracker/domain';
import type { TrackerSession } from '@/lib/ui/tracker-session';
import { Jobs, TrackerPane } from './TrackerPane';

const sheet = sheetFromId('abc');
const noop = (): void => undefined;

const session: TrackerSession = {
  view: { kind: 'connected', sheet, sync: NO_SYNC, busy: false },
  act: noop,
  pending: undefined,
};

function rowsSession(
  load: RowsLoad,
  state: RowsState = EMPTY_ROWS,
): RowsSession {
  return {
    state,
    load,
    refreshing: false,
    refresh: noop,
    change: noop,
    retry: noop,
    keepMine: noop,
    discard: noop,
  };
}

const READY: RowsLoad = {
  kind: 'ready',
  readAt: Date.now(),
  refreshFailed: false,
};

function render(rows: RowsSession, expired = false): string {
  return renderToStaticMarkup(
    <Jobs rows={rows} session={session} sheet={sheet} expired={expired} />,
  );
}

function stateWith(...rows: ReturnType<typeof jobRow>[]): RowsState {
  return rowsReducer(EMPTY_ROWS, {
    type: 'loaded',
    rows,
    editable: ['Status', 'Notes'],
  });
}

describe('Job tracker pane states', () => {
  test('offers Connect Google Sheets when not connected', () => {
    const html = renderToStaticMarkup(
      <TrackerPane
        active
        session={{
          view: { kind: 'disconnected', busy: false },
          act: noop,
          pending: undefined,
        }}
      />,
    );
    expect(html).toContain('Connect Google Sheets');
    expect(html).not.toContain('Search');
  });

  test('says the sheet was not found with a New sheet key', () => {
    const html = renderToStaticMarkup(
      <TrackerPane
        active
        session={{
          view: { kind: 'missing', sheet, sync: NO_SYNC, busy: false },
          act: noop,
          pending: undefined,
        }}
      />,
    );
    expect(html).toContain('Sheet not found.');
    expect(html).toContain('New sheet');
  });

  test('says it is reading while loading', () => {
    expect(render(rowsSession({ kind: 'loading' }))).toContain(
      'Reading your sheet',
    );
  });

  test('says it could not read the sheet and offers to try again', () => {
    const html = render(rowsSession({ kind: 'failed', reason: 'error' }));
    expect(html).toContain('Couldn&#x27;t read your sheet.');
    expect(html).toContain('Try again');
  });

  test('offers Reconnect when sign-in expired', () => {
    const html = render(
      rowsSession({ kind: 'failed', reason: 'auth-expired' }),
    );
    expect(html).toContain('Google sign-in expired.');
    expect(html).toContain('Reconnect');
  });

  test('an empty sheet explains how jobs arrive', () => {
    expect(render(rowsSession(READY))).toContain('No jobs in your sheet yet');
  });
});

describe('Job tracker list', () => {
  const a = jobRow({ jobId: '1', status: 'Applied' });
  const b = jobRow({ jobId: '2', status: 'Mystery state', notes: '=SUM(A1)' });
  const c = jobRow({ jobId: '3', status: '' });

  test('shows the count, the job link and read only facts without edit controls for them', () => {
    const html = render(rowsSession(READY, stateWith(a, b, c)));
    expect(html).toContain('3 jobs');
    expect(html).toContain('href="https://www.linkedin.com/jobs/view/1/"');
    expect(html).toContain('Company 1');
    expect(html).toContain('Status for Company 1, Title 1');
    expect(html).toContain('Notes for Company 1, Title 1');
    expect((html.match(/<select/g) ?? []).length).toBe(4 + 3);
    expect((html.match(/<textarea/g) ?? []).length).toBe(3);
  });

  test('a status outside the list is shown, not rewritten, and notes starting with = stay text', () => {
    const html = render(rowsSession(READY, stateWith(b)));
    expect(html).toContain('Mystery state');
    expect(html).toContain('=SUM(A1)');
  });

  test('a blank status reads No status', () => {
    expect(render(rowsSession(READY, stateWith(c)))).toContain('No status');
  });

  test('a failed save shows the problem and keeps the typed note', () => {
    const typed = [
      { type: 'changed', rowKey: a.key, field: 'Notes', value: 'keep me' },
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      { type: 'failed', rowKey: a.key, field: 'Notes', problem: 'error' },
    ] as const;
    const state = typed.reduce(rowsReducer, stateWith(a));
    const html = render(rowsSession(READY, state));
    expect(html).toContain('Note not saved.');
    expect(html).toContain('keep me');
    expect(html).toContain('Try again');
    expect(html).toContain('Undo');
    expect(html).toContain('1 unsaved');
  });

  test('a conflict shows the sheet value next to the choice', () => {
    const state = [
      { type: 'changed', rowKey: a.key, field: 'Notes', value: 'mine' },
      { type: 'sending', rowKey: a.key, field: 'Notes' },
      { type: 'conflicted', rowKey: a.key, field: 'Notes', theirs: 'theirs' },
    ].reduce((s, event) => rowsReducer(s, event as never), stateWith(a));
    const html = render(rowsSession(READY, state));
    expect(html).toContain('changed in the sheet to');
    expect(html).toContain('Keep mine');
    expect(html).toContain('Use sheet’s');
  });

  test('a duplicate row is read only with a reason', () => {
    const html = render(
      rowsSession(READY, stateWith(jobRow({ jobId: '1', editable: false }))),
    );
    expect(html).toContain('this one is read only');
    expect(html).toContain('disabled');
  });

  test('a sheet with no Notes column says so', () => {
    const state = rowsReducer(EMPTY_ROWS, {
      type: 'loaded',
      rows: [a],
      editable: ['Status'],
    });
    expect(render(rowsSession(READY, state))).toContain('no Notes column');
  });

  test('a failed refresh keeps the rows and says so', () => {
    const html = render(
      rowsSession(
        { kind: 'ready', readAt: Date.now(), refreshFailed: true },
        stateWith(a),
      ),
    );
    expect(html).toContain('Couldn&#x27;t refresh');
    expect(html).toContain('Company 1');
  });

  test('sign-in expired while rows are showing offers Reconnect above them', () => {
    const html = render(rowsSession(READY, stateWith(a)), true);
    expect(html).toContain('Saving is paused');
    expect(html).toContain('Company 1');
  });
});
