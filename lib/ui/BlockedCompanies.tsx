import { useEffect, useState, type ReactElement } from 'react';
import { CloseIcon } from '@/components/ui/icons';
import { SearchWell } from './SearchWell';
import type { StoredBlocklistRead } from '@/lib/block/domain';
import { requestUnblock, watchBlocklist } from '@/lib/block/store';

export type BlockedCompanyRow = { readonly name: string };

const EMPTY_TEXT =
  'No blocked companies. Block one from a job card or the job details.';

export const BLOCKLIST_UNREADABLE_TEXT = 'Could not load blocked companies.';

export function useBlocklistSession(): {
  readonly companies: readonly BlockedCompanyRow[] | null | undefined;
  readonly unblock: (name: string) => void;
  readonly failureText: string | undefined;
} {
  const [read, setRead] = useState<StoredBlocklistRead | undefined>(undefined);
  const [unblockFailure, setUnblockFailure] = useState<string | undefined>(
    undefined,
  );

  useEffect(() => watchBlocklist(setRead), []);

  function unblock(name: string): void {
    setUnblockFailure(undefined);
    requestUnblock(name).catch(() => {
      setUnblockFailure('Could not unblock that company. Try again.');
    });
  }

  if (read === undefined) {
    return { companies: undefined, unblock, failureText: unblockFailure };
  }
  if (read.status === 'unreadable') {
    return {
      companies: null,
      unblock,
      failureText: unblockFailure ?? BLOCKLIST_UNREADABLE_TEXT,
    };
  }
  return { companies: read.list.entries, unblock, failureText: unblockFailure };
}

export function matchingCompanies(
  companies: readonly BlockedCompanyRow[],
  query: string,
): readonly BlockedCompanyRow[] {
  const needle = query.trim().toLowerCase();
  return companies.filter(({ name }) => name.toLowerCase().includes(needle));
}

export function BlockedCompanyList(props: {
  readonly companies: readonly BlockedCompanyRow[];
  readonly query?: string;
  readonly onUnblock: (name: string) => void;
}): ReactElement {
  const query = (props.query ?? '').trim();
  if (props.companies.length === 0) {
    return <p className="py-2.5 text-muted-foreground">{EMPTY_TEXT}</p>;
  }
  const shown = matchingCompanies(props.companies, query);
  if (shown.length === 0) {
    return (
      <p className="py-2.5 text-muted-foreground">
        No blocked company matches “{query}”.
      </p>
    );
  }
  return (
    <ul>
      {shown.map(({ name }) => (
        <li
          key={name}
          className="flex h-11 items-center gap-2 border-b border-border"
        >
          <span className="flex-1 truncate">{name}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Unblock ${name}`}
            onClick={() => {
              props.onUnblock(name);
            }}
          >
            <CloseIcon />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BlockedCompaniesPane(props: {
  readonly companies: readonly BlockedCompanyRow[] | null | undefined;
  readonly failureText: string | undefined;
  readonly onUnblock: (name: string) => void;
}): ReactElement {
  const [query, setQuery] = useState('');
  const { companies } = props;
  return (
    <>
      <h1 className="text-xl font-semibold">Blocked companies</h1>
      <p className="mt-1 mb-5 text-muted-foreground">
        Their jobs are hidden from results. Block more from a job card or the
        job details.
      </p>
      {props.failureText === undefined ? null : (
        <p role="alert" className="mb-2 text-destructive">
          {props.failureText}
        </p>
      )}
      {companies == null || companies.length === 0 ? null : (
        <SearchWell
          query={query}
          onQuery={setQuery}
          label="Search blocked companies"
        />
      )}
      {companies == null ? null : (
        <div className="min-h-0 flex-1 overflow-auto border-t border-border">
          <BlockedCompanyList
            companies={companies}
            query={query}
            onUnblock={props.onUnblock}
          />
        </div>
      )}
    </>
  );
}
