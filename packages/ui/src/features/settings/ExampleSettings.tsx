import { DEFAULT_VOLATILE_HEADERS } from '@pigeon/core';
import { useState } from 'react';

import { usePreferences } from '../../app/preferences';
import { Button, Switch, Textarea } from '../../components/ui';

/** Settings → Responses → compare each response with the request's baseline example. */
export function AutoCompareControl({ id }: { id: string }) {
  const autoCompare = usePreferences((s) => s.autoCompare);
  const setAutoCompare = usePreferences((s) => s.setAutoCompare);
  return (
    <Switch
      id={id}
      data-testid="preference-auto-compare"
      checked={autoCompare}
      onChange={(event) => setAutoCompare(event.target.checked)}
    />
  );
}

/**
 * Settings → Responses → the response headers "Save as example" leaves out because they change
 * on every call (file-format.md §2.6). One name per line.
 */
export function VolatileHeadersControl({ id }: { id: string }) {
  const headers = usePreferences((s) => s.volatileHeaders);
  const setHeaders = usePreferences((s) => s.setVolatileHeaders);
  const [text, setText] = useState(() => headers.join('\n'));
  const [editing, setEditing] = useState(false);
  const apply = (value: string) => {
    setText(value);
    setHeaders(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    );
  };
  const isDefault =
    headers.length === DEFAULT_VOLATILE_HEADERS.length &&
    headers.every((header, index) => header === DEFAULT_VOLATILE_HEADERS[index]);
  const count = `${headers.length} ${headers.length === 1 ? 'header' : 'headers'}`;
  const shown = headers.slice(0, 4);
  const restore = (
    <Button
      size="xs"
      data-testid="reset-volatile-headers"
      disabled={isDefault}
      onClick={() => {
        setText(DEFAULT_VOLATILE_HEADERS.join('\n'));
        setHeaders(DEFAULT_VOLATILE_HEADERS);
      }}
    >
      Restore defaults
    </Button>
  );

  if (!editing) {
    // Folded: the list is long and rarely changed.
    return (
      <div data-testid="example-settings" className="flex flex-col gap-2">
        <span
          data-testid="volatile-headers-summary"
          className="text-xs leading-relaxed text-fg-muted"
        >
          <span className="text-fg">{count}</span>
          {shown.length > 0 && (
            <>
              {' · '}
              <span className="font-mono">{shown.join(', ')}</span>
              {headers.length > shown.length && ` and ${headers.length - shown.length} more`}
            </>
          )}
          {isDefault && ' (defaults)'}
        </span>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="xs"
            id={id}
            data-testid="edit-volatile-headers"
            aria-expanded={false}
            onClick={() => {
              setText(headers.join('\n'));
              setEditing(true);
            }}
          >
            Edit list
          </Button>
          {restore}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="example-settings">
      <Textarea
        mono
        id={id}
        data-testid="preference-volatile-headers"
        value={text}
        rows={8}
        spellCheck={false}
        autoFocus
        onChange={(event) => apply(event.target.value)}
      />
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-fg-muted">
        <span>One header name per line, any letter case · {count}</span>
        <span className="flex flex-wrap gap-1.5">
          {restore}
          <Button
            size="xs"
            variant="primary"
            data-testid="done-volatile-headers"
            aria-expanded
            onClick={() => setEditing(false)}
          >
            Done
          </Button>
        </span>
      </div>
    </div>
  );
}
