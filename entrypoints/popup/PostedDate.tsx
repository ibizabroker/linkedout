import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { Switch } from '@/components/ui/switch';
import {
  POSTED_DAY_PRESETS_HOURS,
  POSTED_HOUR_PRESETS_HOURS,
  offPosted,
  postedDayPreset,
  postedHourPreset,
  postedLabel,
  type PostedLimit,
} from '@/lib/hide/posted-date';
import { requestPostedLimit, watchPostedLimit } from '@/lib/hide/posted-store';

export const POSTED_SAVE_FAILED_TEXT =
  'Your posted date limit could not be saved. Try again.';

export type PostedSession = {
  readonly limit: PostedLimit | undefined;
  readonly failed: boolean;
  readonly setEnabled: (enabled: boolean) => void;
  readonly choose: (hours: number) => void;
};

export function usePostedSession(): PostedSession {
  const [limit, setLimit] = useState<PostedLimit | undefined>(undefined);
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
        }
      },
    );
  }

  return {
    limit,
    failed,
    setEnabled(enabled) {
      const current = limitRef.current;
      if (current !== undefined) {
        save({ enabled, hours: current.hours });
      }
    },
    choose(hours) {
      const current = limitRef.current;
      if (current !== undefined && current.hours !== hours) {
        save({ enabled: current.enabled, hours });
      }
    },
  };
}

export function PostedRows(props: {
  readonly session: PostedSession;
}): ReactElement | null {
  const { limit, setEnabled, choose } = props.session;
  if (limit === undefined) {
    return null;
  }

  const hourPreset = postedHourPreset(limit.hours);

  return (
    <>
      <Switch
        label="Older than"
        value={limit.enabled ? postedLabel(limit.hours) : 'Shown'}
        checked={limit.enabled}
        onCheckedChange={setEnabled}
      />
      {limit.enabled ? (
        <div className="flex flex-col gap-1 px-3 pt-0.5 pb-1">
          <Presets
            label="Posted within"
            presets={POSTED_DAY_PRESETS_HOURS}
            selected={postedDayPreset(limit.hours)}
            text={postedLabel}
            spoken={postedLabel}
            onChoose={choose}
          />
          {hourPreset === undefined ? null : (
            <Presets
              label="Hours"
              presets={POSTED_HOUR_PRESETS_HOURS}
              selected={hourPreset}
              text={(hours) => `${hours}h`}
              spoken={(hours) => (hours === 1 ? '1 hour' : `${hours} hours`)}
              onChoose={choose}
            />
          )}
        </div>
      ) : null}
    </>
  );
}

function Presets(props: {
  readonly label: string;
  readonly presets: readonly number[];
  readonly selected: number;
  readonly text: (hours: number) => string;
  readonly spoken: (hours: number) => string;
  readonly onChoose: (hours: number) => void;
}): ReactElement {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="flex rounded-md bg-well p-0.5"
    >
      {props.presets.map((hours) => (
        <label
          key={hours}
          className="relative flex h-6 flex-1 cursor-pointer items-center justify-center rounded-sm text-xs whitespace-nowrap text-muted-foreground tabular-nums hover:text-foreground has-checked:bg-tint has-checked:font-medium has-checked:text-accent-text has-focus-visible:ring-2 has-focus-visible:ring-ring"
        >
          <input
            type="radio"
            name={name}
            className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
            aria-label={props.spoken(hours)}
            checked={hours === props.selected}
            onChange={() => {
              props.onChoose(hours);
            }}
          />
          <span aria-hidden="true">{props.text(hours)}</span>
        </label>
      ))}
    </div>
  );
}
