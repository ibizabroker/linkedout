import { useEffect, useRef, useState, type ReactElement } from 'react';
import { STATUSES } from '@/lib/tracker/columns';
import { Key } from '@/components/ui/key';
import { ExternalLinkIcon } from '@/components/ui/icons';
import {
  editKey,
  shownValue,
  type CellEdit,
  type RowsState,
  type SaveProblem,
} from '@/lib/tracker/edit-state';
import { metaParts } from '@/lib/tracker/job-view';
import {
  NOTES_LIMIT,
  type EditField,
  type TrackerRow,
} from '@/lib/tracker/sheet-grid';
import { warnBeforeLeaving, type RowsSession } from '@/lib/ui/tracker-rows';

const PROBLEM_TEXT: Readonly<Record<SaveProblem, string>> = {
  error: "Couldn't reach Google.",
  'auth-expired': 'Google sign-in expired.',
  missing: 'Your sheet was not found.',
  consent: 'Allow sending job details to your sheet to save.',
  'row-missing': 'This row is no longer in the sheet.',
  ambiguous: 'Another row in the sheet looks the same.',
  'no-column': 'Your sheet has no column for this.',
  gone: 'This row changed or was removed in the sheet.',
};

const FIELD_LABEL: Readonly<Record<EditField, string>> = {
  Status: 'Status',
  Notes: 'Note',
};

export function rowLabel(row: TrackerRow): string {
  const { company, title } = row.identity;
  return (
    [company, title].filter((part) => part !== '').join(', ') || 'Untitled row'
  );
}

export function JobRow(props: {
  readonly row: TrackerRow;
  readonly state: RowsState;
  readonly session: RowsSession;
  readonly now: number;
}): ReactElement {
  const { row, state, session } = props;
  const label = rowLabel(row);
  const canEdit = (field: EditField): boolean =>
    row.editable &&
    !state.gone.includes(row.key) &&
    state.editable.includes(field);
  const edits = (['Status', 'Notes'] as const).flatMap((field) => {
    const edit = state.edits[editKey(row.key, field)];
    return edit === undefined ? [] : [edit];
  });
  const lock = row.editable
    ? undefined
    : 'Two rows in your sheet look the same, so this one is read only.';
  return (
    <li className="grid gap-x-4 gap-y-2 border-b border-border py-3 [contain-intrinsic-size:auto_104px] [content-visibility:auto] md:grid-cols-[minmax(0,1.5fr)_9.5rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate font-semibold">
            {row.identity.company || 'No company'}
          </span>
        </div>
        <div className="min-w-0">
          {row.link === null ? (
            <span>{row.identity.title || 'No title'}</span>
          ) : (
            <a
              href={row.link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 rounded-sm underline decoration-border underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate">
                {row.identity.title || 'No title'}
              </span>
              <span className="text-muted-foreground">
                <ExternalLinkIcon />
              </span>
              <span className="sr-only">
                Opens the job on LinkedIn in a new tab
              </span>
            </a>
          )}
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {metaParts(row, props.now).join(' · ')}
        </p>
      </div>
      <div className="min-w-0">
        <StatusSelect
          label={label}
          value={shownValue(state, row, 'Status')}
          disabled={!canEdit('Status')}
          invalid={state.edits[editKey(row.key, 'Status')]?.phase === 'failed'}
          onChange={(value) => {
            session.change(row.key, 'Status', value);
          }}
        />
      </div>
      <div className="min-w-0">
        <NotesField
          label={label}
          value={shownValue(state, row, 'Notes')}
          disabled={!canEdit('Notes')}
          invalid={state.edits[editKey(row.key, 'Notes')]?.phase === 'failed'}
          onCommit={(value, seen) => {
            session.change(row.key, 'Notes', value, seen);
          }}
        />
      </div>
      {edits.length === 0 && lock === undefined ? null : (
        <div className="flex flex-col gap-1.5 md:col-span-3 md:col-start-1">
          {lock === undefined ? null : (
            <p className="text-[13px] text-muted-foreground">{lock}</p>
          )}
          {edits.map((edit) => (
            <EditLine
              key={edit.field}
              edit={edit}
              label={label}
              session={session}
            />
          ))}
        </div>
      )}
    </li>
  );
}

function StatusSelect(props: {
  readonly label: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly invalid: boolean;
  readonly onChange: (value: string) => void;
}): ReactElement {
  const listed = (STATUSES as readonly string[]).includes(props.value);
  return (
    <select
      aria-label={`Status for ${props.label}`}
      aria-invalid={props.invalid ? true : undefined}
      className="field-select w-full"
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => {
        props.onChange(event.target.value);
      }}
    >
      {props.value === '' ? (
        <option value="" disabled>
          No status
        </option>
      ) : listed ? null : (
        <option value={props.value} disabled>
          {props.value}
        </option>
      )}
      {STATUSES.map((status) => (
        <option key={status} value={status}>
          {status}
        </option>
      ))}
    </select>
  );
}

type NoteDraft = { readonly seen: string; readonly text: string };

function NotesField(props: {
  readonly label: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly invalid: boolean;
  readonly onCommit: (value: string, seen: string) => void;
}): ReactElement {
  const [draft, setDraft] = useState<NoteDraft | undefined>(undefined);
  const cancelled = useRef(false);
  const commitLeftover = useRef<() => void>(undefined);
  const { onCommit } = props;
  useEffect(() => {
    if (draft === undefined || draft.text === draft.seen) {
      commitLeftover.current = undefined;
      return;
    }
    commitLeftover.current = () => {
      onCommit(draft.text, draft.seen);
    };
    return warnBeforeLeaving();
  }, [draft, onCommit]);
  useEffect(() => () => commitLeftover.current?.(), []);
  return (
    <textarea
      aria-label={`Notes for ${props.label}`}
      aria-invalid={props.invalid ? true : undefined}
      className="note-field"
      rows={2}
      maxLength={NOTES_LIMIT}
      placeholder={props.disabled ? '' : 'Add a note'}
      value={draft?.text ?? props.value}
      readOnly={props.disabled}
      onChange={(event) => {
        setDraft({
          seen: draft?.seen ?? props.value,
          text: event.target.value,
        });
      }}
      onBlur={() => {
        setDraft(undefined);
        if (cancelled.current) {
          cancelled.current = false;
        } else if (draft !== undefined && draft.text !== draft.seen) {
          onCommit(draft.text, draft.seen);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          cancelled.current = true;
          event.currentTarget.blur();
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function EditLine(props: {
  readonly edit: CellEdit;
  readonly label: string;
  readonly session: RowsSession;
}): ReactElement | null {
  const { edit, session } = props;
  const name = FIELD_LABEL[edit.field];
  const act = (action: 'retry' | 'keepMine' | 'discard'): (() => void) => {
    return () => {
      session[action](edit.rowKey, edit.field);
    };
  };
  if (edit.phase === 'dirty' || edit.phase === 'saving') {
    return (
      <p role="status" className="text-[13px] text-muted-foreground">
        {name === 'Status' ? 'Saving status…' : 'Saving note…'}
      </p>
    );
  }
  if (edit.phase === 'conflict') {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]"
      >
        <p className="min-w-0 text-destructive">
          {name} changed in the sheet to “
          {edit.theirs === '' ? 'empty' : edit.theirs}”. Yours was not saved.
        </p>
        <span className="flex gap-1.5">
          <Key
            onClick={act('keepMine')}
            aria-label={`Keep my ${name.toLowerCase()} for ${props.label}`}
          >
            Keep mine
          </Key>
          <Key
            tone="neutral"
            onClick={act('discard')}
            aria-label={`Use the sheet's ${name.toLowerCase()} for ${props.label}`}
          >
            Use sheet’s
          </Key>
        </span>
      </div>
    );
  }
  const gone = edit.problem === 'gone';
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]"
    >
      <p className="min-w-0 text-destructive">
        {name} not saved. {PROBLEM_TEXT[edit.problem ?? 'error']}
      </p>
      <span className="flex gap-1.5">
        {gone ? null : (
          <Key
            onClick={act('retry')}
            aria-label={`Try saving ${name.toLowerCase()} again for ${props.label}`}
          >
            Try again
          </Key>
        )}
        <Key
          tone="neutral"
          onClick={act('discard')}
          aria-label={`Undo ${name.toLowerCase()} change for ${props.label}`}
        >
          Undo
        </Key>
      </span>
    </div>
  );
}
