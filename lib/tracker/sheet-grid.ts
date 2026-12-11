import { COLUMNS, type Column } from './columns.ts';
import { fromSerial } from '../stats/sheet-values.ts';
import { jobLink } from './row.ts';

export type EditField = 'Status' | 'Notes';
export const EDIT_FIELDS: readonly EditField[] = ['Status', 'Notes'];
export const NOTES_LIMIT = 5000;

export type JobIdentity = {
  readonly jobId: string;
  readonly appliedOn: string;
  readonly company: string;
  readonly title: string;
};

export type RowEdit = {
  readonly identity: JobIdentity;
  readonly field: EditField;
  readonly expected: string;
  readonly value: string;
};

export type TrackerRow = {
  readonly key: string;
  readonly identity: JobIdentity;
  readonly appliedAt: number | null;
  readonly location: string;
  readonly workplace: string;
  readonly appliedVia: string;
  readonly applicants: string;
  readonly reposted: string;
  readonly lastUpdate: string;
  readonly status: string;
  readonly notes: string;
  readonly link: string | null;
  readonly editable: boolean;
};

export type ColumnMap = Readonly<Partial<Record<Column, number>>>;

export type GridRecord = { readonly index: number; readonly cells: readonly unknown[] };

export type Grid = {
  readonly columns: ColumnMap;
  readonly records: readonly GridRecord[];
};

export type EditPlan =
  | {
      readonly kind: 'write';
      readonly rowIndex: number;
      readonly columnIndex: number;
      readonly value: string;
      readonly lastUpdate: { readonly columnIndex: number; readonly serial: number } | undefined;
    }
  | { readonly kind: 'conflict'; readonly current: string }
  | { readonly kind: 'refused'; readonly reason: 'row-missing' | 'ambiguous' | 'no-column' };

export function identityKey(identity: JobIdentity): string {
  return JSON.stringify([identity.jobId, identity.appliedOn, identity.company, identity.title]);
}

export function cellText(cell: unknown): string {
  return typeof cell === 'string'
    ? cell
    : typeof cell === 'number' || typeof cell === 'boolean'
      ? String(cell)
      : '';
}

export function parseGrid(raw: unknown): Grid | undefined {
  const values = (raw as { values?: unknown } | null)?.values;
  if (!Array.isArray(values) || !Array.isArray(values[0])) {
    return undefined;
  }
  const columns: Partial<Record<Column, number>> = {};
  (values[0] as unknown[]).forEach((cell, index) => {
    const name = cellText(cell).trim().toLowerCase();
    const column = COLUMNS.find((candidate) => candidate.toLowerCase() === name);
    if (column !== undefined && columns[column] === undefined) {
      columns[column] = index;
    }
  });
  if (columns.Company === undefined && columns['Job title'] === undefined) {
    return undefined;
  }
  const records: GridRecord[] = [];
  values.slice(1).forEach((row: unknown, offset) => {
    if (Array.isArray(row) && row.some((cell) => cellText(cell).trim() !== '')) {
      records.push({ index: offset + 1, cells: row });
    }
  });
  return { columns, records };
}

function cellAt(grid: Grid, record: GridRecord, column: Column): unknown {
  const index = grid.columns[column];
  return index === undefined ? undefined : record.cells[index];
}

function textAt(grid: Grid, record: GridRecord, column: Column): string {
  return cellText(cellAt(grid, record, column));
}

function identityOf(grid: Grid, record: GridRecord): JobIdentity {
  return {
    jobId: textAt(grid, record, 'Job ID').trim(),
    appliedOn: textAt(grid, record, 'Applied on').trim(),
    company: textAt(grid, record, 'Company').trim(),
    title: textAt(grid, record, 'Job title').trim(),
  };
}

function timeOf(cell: unknown): number | null {
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    return fromSerial(cell);
  }
  const text = cellText(cell).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}/.test(text) ? Date.parse(text.replace(' ', 'T')) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function dayText(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateText(cell: unknown): string {
  const time = timeOf(cell);
  return time === null ? cellText(cell).trim() : dayText(time);
}

function httpsUrl(text: string): string | null {
  try {
    return new URL(text).protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

function linkOf(cell: unknown, jobId: string): string | null {
  return httpsUrl(cellText(cell).trim()) ?? (/^\d+$/.test(jobId) ? jobLink(jobId) : null);
}

export function toRows(grid: Grid): readonly TrackerRow[] {
  const identities = grid.records.map((record) => identityOf(grid, record));
  const counts = new Map<string, number>();
  for (const identity of identities) {
    const key = identityKey(identity);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return grid.records.map((record, at) => {
    const identity = identities[at]!;
    const key = identityKey(identity);
    return {
      key,
      identity,
      appliedAt: timeOf(cellAt(grid, record, 'Applied on')),
      location: textAt(grid, record, 'Location').trim(),
      workplace: textAt(grid, record, 'Workplace').trim(),
      appliedVia: textAt(grid, record, 'Applied via').trim(),
      applicants: textAt(grid, record, 'Applicants when applied').trim(),
      reposted: textAt(grid, record, 'Reposted').trim(),
      lastUpdate: dateText(cellAt(grid, record, 'Last update')),
      status: textAt(grid, record, 'Status'),
      notes: textAt(grid, record, 'Notes'),
      link: linkOf(cellAt(grid, record, 'Job link'), identity.jobId),
      editable: counts.get(key) === 1,
    };
  });
}

export function editableFields(grid: Grid): readonly EditField[] {
  return EDIT_FIELDS.filter((field) => grid.columns[field] !== undefined);
}

export function planEdit(grid: Grid, edit: RowEdit, todaySerial: number): EditPlan {
  const columnIndex = grid.columns[edit.field];
  if (columnIndex === undefined) {
    return { kind: 'refused', reason: 'no-column' };
  }
  const key = identityKey(edit.identity);
  const matches = grid.records.filter((record) => identityKey(identityOf(grid, record)) === key);
  const record = matches[0];
  if (record === undefined) {
    return { kind: 'refused', reason: 'row-missing' };
  }
  if (matches.length > 1) {
    return { kind: 'refused', reason: 'ambiguous' };
  }
  const current = textAt(grid, record, edit.field);
  if (current !== edit.expected && current !== edit.value) {
    return { kind: 'conflict', current };
  }
  const updateColumn = grid.columns['Last update'];
  const bumps = updateColumn !== undefined && typeof record.cells[updateColumn] === 'number';
  return {
    kind: 'write',
    rowIndex: record.index,
    columnIndex,
    value: edit.value,
    lastUpdate: bumps ? { columnIndex: updateColumn, serial: todaySerial } : undefined,
  };
}
