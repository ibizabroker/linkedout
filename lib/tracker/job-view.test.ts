import { describe, expect, test } from 'bun:test';
import {
  appliedLabel,
  metaParts,
  NO_CRITERIA,
  NO_STATUS,
  OTHER_STATUS,
  isFiltered,
  statusOptions,
  viewRows,
  workplaceOptions,
  type Criteria,
} from './job-view.ts';
import { jobRow } from './test-rows.ts';

const NOW = Date.UTC(2026, 2, 1);

const rows = [
  jobRow({
    jobId: '1',
    identity: { jobId: '1', appliedOn: 'a', company: 'Zeta', title: 'Designer' },
    appliedAt: Date.UTC(2026, 1, 1),
    status: 'Applied',
    notes: 'Met Priya at the fair',
  }),
  jobRow({
    jobId: '2',
    identity: { jobId: '2', appliedOn: 'b', company: 'alpha', title: 'Engineer' },
    appliedAt: Date.UTC(2026, 1, 20),
    status: 'Interviewing',
    workplace: 'Hybrid',
    location: 'Paris',
  }),
  jobRow({
    jobId: '3',
    identity: { jobId: '3', appliedOn: 'c', company: 'Beta', title: 'Engineer' },
    appliedAt: null,
    status: 'On hold',
    lastUpdate: 'whenever',
  }),
  jobRow({
    jobId: '4',
    identity: { jobId: '4', appliedOn: 'd', company: '', title: 'Mystery' },
    appliedAt: Date.UTC(2026, 1, 10),
    status: '',
    lastUpdate: '2026-02-28',
  }),
];

const names = (criteria: Partial<Criteria>, pinned?: Set<string>): string[] =>
  viewRows(rows, { ...NO_CRITERIA, ...criteria }, NOW, pinned).map(
    (row) => row.identity.company || row.identity.title,
  );

describe('sorting', () => {
  test('newest applied first by default, rows without a date last', () => {
    expect(names({})).toEqual(['alpha', 'Mystery', 'Zeta', 'Beta']);
  });

  test('oldest applied first keeps undated rows last', () => {
    expect(names({ sort: 'oldest' })).toEqual(['Zeta', 'Mystery', 'alpha', 'Beta']);
  });

  test('company sorts ignoring case with blanks last, both ways', () => {
    expect(names({ sort: 'company' })).toEqual(['alpha', 'Beta', 'Zeta', 'Mystery']);
    expect(names({ sort: 'company-desc' })).toEqual(['Zeta', 'Beta', 'alpha', 'Mystery']);
  });

  test('status follows the pipeline order with other values last', () => {
    expect(names({ sort: 'status' })).toEqual(['Zeta', 'alpha', 'Mystery', 'Beta']);
  });

  test('recently updated puts hand-typed dates last', () => {
    expect(names({ sort: 'updated' })[0]).toBe('Mystery');
    expect(names({ sort: 'updated' }).at(-1)).toBe('Beta');
  });
});

describe('searching and filtering', () => {
  test('search covers company, title, location and notes', () => {
    expect(names({ query: 'zeta' })).toEqual(['Zeta']);
    expect(names({ query: 'engineer' })).toEqual(['alpha', 'Beta']);
    expect(names({ query: 'paris' })).toEqual(['alpha']);
    expect(names({ query: 'priya' })).toEqual(['Zeta']);
  });

  test('every word must match, in any order', () => {
    expect(names({ query: 'engineer paris' })).toEqual(['alpha']);
    expect(names({ query: 'paris zeta' })).toEqual([]);
  });

  test('status filter handles listed, other and blank values', () => {
    expect(names({ status: 'Interviewing' })).toEqual(['alpha']);
    expect(names({ status: OTHER_STATUS })).toEqual(['Beta']);
    expect(names({ status: NO_STATUS })).toEqual(['Mystery']);
  });

  test('workplace and applied range narrow the list', () => {
    expect(names({ workplace: 'Hybrid' })).toEqual(['alpha']);
    expect(names({ applied: '30' })).toEqual(['alpha', 'Mystery', 'Zeta']);
    expect(names({ applied: '7' })).toEqual([]);
  });

  test('a pinned row stays visible when it no longer matches', () => {
    expect(names({ status: 'Offer' }, new Set([rows[0]!.key]))).toEqual(['Zeta']);
  });

  test('knows when anything narrows the list', () => {
    expect(isFiltered(NO_CRITERIA)).toBe(false);
    expect(isFiltered({ ...NO_CRITERIA, query: '  ' })).toBe(false);
    expect(isFiltered({ ...NO_CRITERIA, sort: 'company' })).toBe(false);
    expect(isFiltered({ ...NO_CRITERIA, status: 'Offer' })).toBe(true);
  });

  test('filter options list statuses and only the odd values that exist', () => {
    expect(statusOptions(rows).map((option) => option.label)).toContain('Other');
    expect(statusOptions(rows).map((option) => option.label)).toContain('No status');
    expect(statusOptions([rows[0]!]).map((option) => option.label)).not.toContain('Other');
    expect(workplaceOptions(rows)).toEqual(['Hybrid', 'Remote']);
  });
});

describe('row labels', () => {
  test('shows the applied date, or the typed text when it is not a date', () => {
    const dated = jobRow({ appliedAt: Date.UTC(2026, 0, 5, 12) });
    expect(appliedLabel(dated, Date.UTC(2026, 5, 1))).toContain('5');
    expect(appliedLabel(dated, Date.UTC(2027, 5, 1))).toContain('2026');
    const typed = jobRow({
      appliedAt: null,
      identity: { jobId: '', appliedOn: 'last tuesday', company: 'A', title: 'B' },
    });
    expect(appliedLabel(typed, NOW)).toBe('last tuesday');
  });

  test('meta skips blanks and names reposts and applicants', () => {
    const parts = metaParts(jobRow({ location: '', reposted: 'Yes', applicants: '1' }), NOW);
    expect(parts).toContain('1 applicant');
    expect(parts).toContain('Reposted');
    expect(parts.includes('')).toBe(false);
  });
});
