import { useEffect, useRef, type ReactElement } from 'react';
import { SearchIcon } from '@/components/ui/icons';

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName))
  );
}

export function SearchWell(props: {
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly label: string;
  readonly className?: string;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeydown = (event: KeyboardEvent): void => {
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isTyping(event.target)
      ) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeydown);
    return () => {
      document.removeEventListener('keydown', onKeydown);
    };
  }, []);
  return (
    <label
      className={`${props.className ?? 'mb-4'} flex h-10 flex-none items-center gap-2.5 rounded-md bg-well pr-2 pl-3 text-muted-foreground shadow-[inset_0_1px_2px_rgb(0_0_0/0.08)] focus-within:ring-2 focus-within:ring-ring`}
    >
      <SearchIcon />
      <input
        ref={input}
        type="search"
        placeholder={props.label}
        aria-label={props.label}
        value={props.query}
        onChange={(event) => {
          props.onQuery(event.target.value);
        }}
        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
      />
      <kbd
        aria-hidden="true"
        className="inline-grid h-5 min-w-5 place-items-center rounded-[4px] border border-b-2 border-border border-b-key-edge bg-key px-1.5 font-[inherit] text-[11px] text-muted-foreground"
      >
        /
      </kbd>
    </label>
  );
}
