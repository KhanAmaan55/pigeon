import { formatTimeoutPreference, usePreferences } from '../../app/preferences';
import { Input } from '../../components/ui';
import { parseNonNegativeInt } from '../request-editor/SettingsTab';

/**
 * Settings → Requests → Timeout: the default for requests that don't set their own in their
 * Settings tab.
 */
export function TimeoutControl({ id }: { id: string }) {
  const timeoutMs = usePreferences((s) => s.execution.timeoutMs);
  const setExecution = usePreferences((s) => s.setExecution);
  return (
    <div data-testid="request-defaults" className="flex items-center gap-2">
      <div className="w-28">
        <Input
          size="sm"
          mono
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          step={1000}
          data-testid="preference-timeout"
          value={timeoutMs}
          onChange={(event) => {
            const value = parseNonNegativeInt(event.target.value);
            if (value !== undefined) setExecution({ timeoutMs: value });
          }}
        />
      </div>
      <span className="text-xs text-fg-muted">milliseconds</span>
      <span data-testid="preference-timeout-label" className="ml-auto text-xs text-fg">
        = {formatTimeoutPreference(timeoutMs)}
      </span>
    </div>
  );
}
