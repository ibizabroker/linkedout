import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Group } from './Group';
import {
  POSTED_STOPS_DAYS,
  offPosted,
  postedLabel,
  postedStopIndex,
  type PostedLimit,
} from '@/lib/hide/posted-date';
import { requestPostedLimit, watchPostedLimit } from '@/lib/hide/posted-store';

export const POSTED_SAVE_FAILED_TEXT =
  'Your posted date limit could not be saved. Try again.';

export type PostedSession = {
  readonly limit: PostedLimit | undefined;
  readonly draftDays: number | undefined;
  readonly failed: boolean;
  readonly setEnabled: (enabled: boolean) => void;
  readonly previewDays: (days: number) => void;
  readonly commitDays: (days: number) => void;
};

export function usePostedSession(
  preview: (limit: PostedLimit) => void,
): PostedSession {
  const [limit, setLimit] = useState<PostedLimit | undefined>(undefined);
  const [draftDays, setDraftDays] = useState<number | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const limitRef = useRef<PostedLimit | undefined>(undefined);
  const savedRef = useRef<PostedLimit | undefined>(undefined);
  const ticket = useRef(0);
  const inflight = useRef(0);

  useEffect(() => {
    return watchPostedLimit((read) => {
      if (inflight.current > 0) {
        return;
      }
      const next = read.status === 'ready' ? read.limit : offPosted();
      limitRef.current = next;
      savedRef.current = next;
      setLimit(next);
    });
  }, []);

  function save(next: PostedLimit): void {
    setFailed(false);
    limitRef.current = next;
    setLimit(next);
    setDraftDays(undefined);
    const mine = ticket.current + 1;
    ticket.current = mine;
    inflight.current += 1;
    void requestPostedLimit(next).then(
      (stored) => {
        inflight.current -= 1;
        if (ticket.current === mine) {
          limitRef.current = stored;
          savedRef.current = stored;
          setLimit(stored);
        }
      },
      () => {
        inflight.current -= 1;
        if (ticket.current !== mine) {
          return;
        }
        setFailed(true);
        const last = savedRef.current;
        if (last !== undefined) {
          limitRef.current = last;
          setLimit(last);
          preview(last);
        }
      },
    );
  }

  return {
    limit,
    draftDays,
    failed,
    setEnabled(enabled) {
      const current = limitRef.current;
      if (current !== undefined) {
        save({ enabled, days: current.days });
      }
    },
    previewDays(days) {
      const current = limitRef.current;
      if (current !== undefined) {
        setDraftDays(days);
        preview({ enabled: current.enabled, days });
      }
    },
    commitDays(days) {
      const current = limitRef.current;
      if (current !== undefined) {
        save({ enabled: current.enabled, days });
      }
    },
  };
}

export function PostedDateSection(props: {
  readonly session: PostedSession;
}): ReactElement | null {
  const { limit, draftDays, setEnabled, previewDays, commitDays } =
    props.session;
  if (limit === undefined) {
    return null;
  }

  const days = draftDays ?? limit.days;
  const stopDays = (index: number | undefined): number | undefined =>
    index === undefined ? undefined : POSTED_STOPS_DAYS[index];

  return (
    <Group label="Posted date (first listing)">
      <Switch
        label="Posted limit"
        value={limit.enabled ? `Hide older than ${postedLabel(days)}` : 'Off'}
        checked={limit.enabled}
        onCheckedChange={setEnabled}
      />
      <div
        className={`flex items-center gap-3 px-3 pt-1 ${limit.enabled ? '' : 'opacity-50'}`}
      >
        <span className="w-[104px] shrink-0 text-muted-foreground">
          Posted within
        </span>
        <Slider
          min={0}
          max={POSTED_STOPS_DAYS.length - 1}
          step={1}
          value={[postedStopIndex(days)]}
          disabled={!limit.enabled}
          onValueChange={([index]) => {
            const stop = stopDays(index);
            if (stop !== undefined) {
              previewDays(stop);
            }
          }}
          onValueCommit={([index]) => {
            const stop = stopDays(index);
            if (stop !== undefined) {
              commitDays(stop);
            }
          }}
          thumbProps={{
            'aria-label': 'Posted within',
            'aria-valuetext': postedLabel(days),
          }}
        />
        <span className="w-14 shrink-0 text-right tabular-nums">
          {postedLabel(days)}
        </span>
      </div>
    </Group>
  );
}
