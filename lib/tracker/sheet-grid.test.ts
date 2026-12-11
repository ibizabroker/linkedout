import { describe, expect, test } from 'bun:test';
import { COLUMNS } from './columns.ts';
import { parseGrid, planEdit, toRows, type RowEdit } from './sheet-grid.ts';

const HEADER = [...COLUMNS];

function record(overrides: Record<string, unknown>): unknown[] {
  const base: Record<string, unknown> = {
    'Applied on': 46000.5,
    Company: 'Acme',
    'Job title': 'Engineer',
    Status: 'Applied',
    Location: 'Berlin',
    Workplace: 'Remote',
    'Applied via': 'Easy Apply',
    'Applicants when applied': 12,
    Reposted: 'No',
    'Last update': 46000,
    Notes: '',
    'Job link': 'https://www.linkedin.com/jobs/view/111/',
    'Job ID': '111',
  };
  return HEADER.map((name) => ({ ...base, ...overrides })[name]);
}

function grid(rows: unknown[][], header: readonly string[] = HEADER) {
  const parsed = parseGrid({ values: [header, ...rows] });
  if (parsed === undefined) {
    throw new Error('no grid');
  }
  return parsed;
}

function edit(overrides: Partial<RowEdit> = {}): RowEdit {
  return {
    identity: { jobId: '111', appliedOn: '46000.5', company: 'Acme', title: 'Engineer' },
    field: 'Notes',
    expected: '',
    value: 'call back',
    ...overrides,
  };
}

describe('header mapping', () => {
  test('columns are found by name wherever they sit', () => {
    const shuffled = [...HEADER].reverse();
    const row = record({ Company: 'Zed' }).reverse();
    const parsed = grid([row], shuffled);
    expect(toRows(parsed)[0]?.identity.company).toBe('Zed');
    expect(toRows(parsed)[0]?.status).toBe('Applied');
  });

  test('names match ignoring case and padding, and extra columns are ignored', () => {
    const parsed = grid([['x', 'Acme', 'Engineer']], ['Extra', ' company ', 'JOB TITLE']);
    expect(toRows(parsed)[0]?.identity.company).toBe('Acme');
  });

  test('a sheet with neither Company nor Job title is not a tracker', () => {
    expect(
      parseGrid({
        values: [
          ['Foo', 'Bar'],
          ['a', 'b'],
        ],
      }),
    ).toBeUndefined();
    expect(parseGrid({})).toBeUndefined();
    expect(parseGrid(null)).toBeUndefined();
  });

  test('a missing column leaves its field empty and not editable', () => {
    const header = HEADER.filter((name) => name !== 'Notes');
    const parsed = grid([record({}).filter((_, i) => HEADER[i] !== 'Notes')], header);
    expect(parsed.columns.Notes).toBeUndefined();
    expect(planEdit(parsed, edit(), 46100)).toEqual({ kind: 'refused', reason: 'no-column' });
  });
});

describe('reading rows', () => {
  test('keeps odd statuses and blank cells as they are', () => {
    const rows = toRows(
      grid([record({ Status: 'Maybe later' }), record({ Status: undefined, 'Job ID': '2' })]),
    );
    expect(rows[0]?.status).toBe('Maybe later');
    expect(rows[1]?.status).toBe('');
  });

  test('applied dates may be serials or typed text', () => {
    const rows = toRows(
      grid([
        record({ 'Applied on': 46000.5 }),
        record({ 'Applied on': '2026-03-04 09:30:00', 'Job ID': '2' }),
        record({ 'Applied on': 'last tuesday', 'Job ID': '3' }),
      ]),
    );
    expect((rows[0]?.appliedAt ?? 0) > 0).toBe(true);
    expect(new Date(rows[1]?.appliedAt ?? 0).getMonth()).toBe(2);
    expect(rows[2]?.appliedAt).toBe(null);
  });

  test('blank rows are skipped but later rows keep their sheet position', () => {
    const parsed = grid([record({}), [], record({ 'Job ID': '2' })]);
    expect(parsed.records.map((entry) => entry.index)).toEqual([1, 3]);
  });

  test('a duplicated identity makes both rows read only', () => {
    const rows = toRows(grid([record({}), record({}), record({ 'Job ID': '2' })]));
    expect(rows.map((row) => row.editable)).toEqual([false, false, true]);
  });

  test('rows without a Job ID are still identified by date, company and title', () => {
    const rows = toRows(grid([record({ 'Job ID': undefined, 'Job link': undefined })]));
    expect(rows[0]?.identity.jobId).toBe('');
    expect(rows[0]?.editable).toBe(true);
    expect(rows[0]?.link).toBe(null);
  });

  test('a link that is not https is dropped', () => {
    const rows = toRows(grid([record({ 'Job link': 'javascript:alert(1)', 'Job ID': 'abc' })]));
    expect(rows[0]?.link).toBe(null);
  });
});

describe('locating a row for an edit', () => {
  test('finds the row wherever it moved to', () => {
    const moved = grid([record({ 'Job ID': '9', Company: 'Other' }), record({})]);
    const plan = planEdit(moved, edit(), 46100);
    expect(plan.kind).toBe('write');
    expect(plan.kind === 'write' ? plan.rowIndex : -1).toBe(2);
  });

  test('refuses when the row is gone', () => {
    expect(planEdit(grid([record({ 'Job ID': '9' })]), edit(), 46100)).toEqual({
      kind: 'refused',
      reason: 'row-missing',
    });
  });

  test('refuses when two rows look the same', () => {
    expect(planEdit(grid([record({}), record({})]), edit(), 46100)).toEqual({
      kind: 'refused',
      reason: 'ambiguous',
    });
  });

  test('the same job applied twice at different times is told apart', () => {
    const twice = grid([record({ 'Applied on': 45000.1 }), record({})]);
    const plan = planEdit(twice, edit(), 46100);
    expect(plan.kind === 'write' ? plan.rowIndex : -1).toBe(2);
  });

  test('reports a conflict when the cell changed since it was read', () => {
    expect(planEdit(grid([record({ Notes: 'edited in the sheet' })]), edit(), 46100)).toEqual({
      kind: 'conflict',
      current: 'edited in the sheet',
    });
  });

  test('writes again without conflict when the sheet already holds the new value', () => {
    expect(planEdit(grid([record({ Notes: 'call back' })]), edit(), 46100).kind).toBe('write');
  });

  test('bumps Last update only when it holds a date', () => {
    const dated = planEdit(grid([record({})]), edit(), 46100);
    expect(dated.kind === 'write' ? dated.lastUpdate : undefined).toEqual({
      columnIndex: HEADER.indexOf('Last update'),
      serial: 46100,
    });
    const typed = planEdit(grid([record({ 'Last update': 'soon' })]), edit(), 46100);
    expect(typed.kind === 'write' ? typed.lastUpdate : 1).toBeUndefined();
    const blank = planEdit(grid([record({ 'Last update': undefined })]), edit(), 46100);
    expect(blank.kind === 'write' ? blank.lastUpdate : 1).toBeUndefined();
  });
});
