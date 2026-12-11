import {
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Key } from '@/components/ui/key';
import { RefreshIcon } from '@/components/ui/icons';
import {
  NO_CRITERIA,
  SORT_LABELS,
  isFiltered,
  statusOptions,
  viewRows,
  workplaceOptions,
  type Criteria,
  type SortKey,
} from '@/lib/tracker/job-view';
import { relativeTime } from '@/lib/stats/relative';
import { SearchWell } from '@/lib/ui/SearchWell';
import {
  ConnectKey,
  NewSheetKey,
  OpenSheetKey,
  ReconnectKey,
} from '@/lib/ui/TrackerKeys';
import { useTrackerRows, type RowsSession } from '@/lib/ui/tracker-rows';
import {
  isSignInExpired,
  jobCount,
  type TrackerSession,
} from '@/lib/ui/tracker-session';
import type { TrackerSheet } from '@/lib/tracker/domain';
import type { TrackerRow } from '@/lib/tracker/sheet-grid';
import { JobRow } from './JobRow';

export function TrackerPane(props: {
  readonly session: TrackerSession;
  readonly active: boolean;
}): ReactElement {
  const { session } = props;
  const { view } = session;
  return (
    <>
      {props.active ? <Heading /> : null}
      {view.kind === 'connected' ? (
        <Connected
          key={view.sheet.spreadsheetId}
          active={props.active}
          session={session}
          sheet={view.sheet}
          expired={isSignInExpired(view)}
          jobsAdded={view.sync.added}
        />
      ) : !props.active ? null : view.kind === 'missing' ? (
        <Problem text="Sheet not found.">
          <NewSheetKey session={session} />
        </Problem>
      ) : view.kind === 'loading' ? null : (
        <Problem text="Connect Google Sheets to work through your applications here.">
          <ConnectKey session={session} />
        </Problem>
      )}
    </>
  );
}

function Heading(): ReactElement {
  return (
    <>
      <h1 className="text-xl font-semibold">Job tracker</h1>
      <p className="mt-1 mb-5 text-muted-foreground">
        The jobs in your tracker sheet. Change a status or add a note here and
        the sheet updates. Everything else is read only, so edit it in the
        sheet.
      </p>
    </>
  );
}

function Problem(props: {
  readonly text: string;
  readonly tone?: 'muted' | 'failed';
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-4">
      <p
        role={props.tone === 'failed' ? 'alert' : undefined}
        className={`min-w-0 flex-1 ${props.tone === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {props.text}
      </p>
      {props.children}
    </div>
  );
}

function Connected(props: {
  readonly active: boolean;
  readonly session: TrackerSession;
  readonly sheet: TrackerSheet;
  readonly expired: boolean;
  readonly jobsAdded: number;
}): ReactElement | null {
  const rows = useTrackerRows(props.active, props.jobsAdded, props.expired);
  if (!props.active) {
    return null;
  }
  return (
    <Jobs
      rows={rows}
      session={props.session}
      sheet={props.sheet}
      expired={props.expired}
    />
  );
}

export function Jobs(props: {
  readonly rows: RowsSession;
  readonly session: TrackerSession;
  readonly sheet: TrackerSheet;
  readonly expired: boolean;
}): ReactElement {
  const { rows, session, sheet } = props;
  const { load } = rows;
  if (load.kind === 'loading') {
    return <Problem text="Reading your sheet…" />;
  }
  if (load.kind === 'failed') {
    if (props.expired || load.reason === 'auth-expired') {
      return (
        <Problem text="Google sign-in expired." tone="failed">
          <ReconnectKey session={session} />
        </Problem>
      );
    }
    if (load.reason === 'missing') {
      return (
        <Problem text="Sheet not found." tone="failed">
          <NewSheetKey session={session} />
        </Problem>
      );
    }
    return (
      <Problem
        text={
          load.reason === 'no-table'
            ? "Couldn't find LinkedOut's columns in the first row of your sheet."
            : "Couldn't read your sheet."
        }
        tone="failed"
      >
        <TryAgainKey rows={rows} />
        <OpenSheetKey sheet={sheet} />
      </Problem>
    );
  }
  return (
    <Loaded
      rows={rows}
      sheet={sheet}
      expired={props.expired}
      session={session}
    />
  );
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

function RefreshKey(props: { readonly rows: RowsSession }): ReactElement {
  return (
    <Key
      iconOnly
      busy={props.rows.refreshing}
      icon={<RefreshIcon />}
      aria-label="Refresh from sheet"
      title="Refresh from sheet"
      onClick={props.rows.refresh}
    />
  );
}

function TryAgainKey(props: { readonly rows: RowsSession }): ReactElement {
  return (
    <Key
      busy={props.rows.refreshing}
      icon={<RefreshIcon />}
      onClick={props.rows.refresh}
    >
      Try again
    </Key>
  );
}

function Loaded(props: {
  readonly rows: RowsSession;
  readonly session: TrackerSession;
  readonly sheet: TrackerSheet;
  readonly expired: boolean;
}): ReactElement {
  const { rows, sheet } = props;
  const { state, load } = rows;
  const now = useNow();
  const [criteria, setCriteria] = useState<Criteria>(NO_CRITERIA);
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
  const change = (next: Partial<Criteria>): void => {
    setCriteria({ ...criteria, ...next });
    setPinned(new Set());
  };
  const shown = useMemo(
    () => viewRows(state.rows, criteria, now, pinned),
    [state.rows, criteria, now, pinned],
  );
  const total = state.rows.length;
  const filtered = isFiltered(criteria);
  const missingFields = (['Status', 'Notes'] as const).filter(
    (field) => !state.editable.includes(field),
  );
  const pinEdits = (rowKey: string): void => {
    setPinned((previous) => new Set(previous).add(rowKey));
  };
  const session: RowsSession = {
    ...rows,
    change: (rowKey, field, value, seen) => {
      pinEdits(rowKey);
      rows.change(rowKey, field, value, seen);
    },
  };
  const unsaved = Object.keys(state.edits).length;
  const refreshFailed = load.kind === 'ready' && load.refreshFailed;

  if (total === 0) {
    return (
      <Problem text="No jobs in your sheet yet. Jobs you apply to on LinkedIn are added here.">
        <RefreshKey rows={rows} />
        <OpenSheetKey sheet={sheet} />
      </Problem>
    );
  }

  return (
    <>
      {props.expired ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="alert" className="flex-1 text-destructive">
            Google sign-in expired. Saving is paused.
          </p>
          <ReconnectKey session={props.session} />
        </div>
      ) : null}
      <SearchWell
        query={criteria.query}
        onQuery={(query) => {
          change({ query });
        }}
        label="Search company, title, location or notes"
        className="mb-3"
      />
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Filter
          label="Status"
          value={criteria.status}
          onChange={(status) => {
            change({ status });
          }}
        >
          <option value="">All statuses</option>
          {statusOptions(state.rows).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Filter>
        <Filter
          label="Workplace"
          value={criteria.workplace}
          onChange={(workplace) => {
            change({ workplace });
          }}
        >
          <option value="">Any workplace</option>
          {workplaceOptions(state.rows).map((workplace) => (
            <option key={workplace} value={workplace}>
              {workplace}
            </option>
          ))}
        </Filter>
        <Filter
          label="Applied"
          value={criteria.applied}
          onChange={(applied) => {
            change({ applied: applied as Criteria['applied'] });
          }}
        >
          <option value="">Any time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </Filter>
        <Filter
          label="Sort"
          value={criteria.sort}
          onChange={(sort) => {
            change({ sort: sort as SortKey });
          }}
        >
          {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
            <option key={key} value={key}>
              {SORT_LABELS[key]}
            </option>
          ))}
        </Filter>
      </div>
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border pb-3">
        <p role="status" className="tabular-nums">
          {filtered ? `${shown.length} of ${jobCount(total)}` : jobCount(total)}
          {unsaved > 0 ? (
            <span className="text-muted-foreground">{` · ${unsaved} unsaved`}</span>
          ) : null}
        </p>
        {filtered ? (
          <Key
            tone="neutral"
            onClick={() => {
              setCriteria({ ...NO_CRITERIA, sort: criteria.sort });
              setPinned(new Set());
            }}
          >
            Clear filters
          </Key>
        ) : null}
        <span className="flex-1" />
        <span className="text-[13px] text-muted-foreground">
          {load.kind === 'ready'
            ? `Updated ${relativeTime(load.readAt, now)}`
            : null}
        </span>
        <RefreshKey rows={rows} />
        <OpenSheetKey sheet={sheet} />
      </div>
      {refreshFailed ? (
        <p role="alert" className="pt-3 text-destructive">
          Couldn't refresh from your sheet. Showing what was last read.
        </p>
      ) : null}
      {missingFields.length === 0 ? null : (
        <p className="pt-3 text-muted-foreground">
          {`Your sheet has no ${missingFields.join(' or ')} column, so ${missingFields.length === 1 ? 'it' : 'they'} can't be changed here.`}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="pt-4 text-muted-foreground">
          No jobs match these filters.
        </p>
      ) : (
        <ul aria-label="Jobs">
          {listKeys(shown).map(({ id, row }) => (
            <JobRow
              key={id}
              row={row}
              state={state}
              session={session}
              now={now}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function listKeys(
  rows: readonly TrackerRow[],
): readonly { id: string; row: TrackerRow }[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const n = seen.get(row.key) ?? 0;
    seen.set(row.key, n + 1);
    return { id: `${row.key}#${n}`, row };
  });
}

function Filter(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[13px] text-muted-foreground">{props.label}</span>
      <select
        className="field-select w-full"
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
      >
        {props.children}
      </select>
    </label>
  );
}
