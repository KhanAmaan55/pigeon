import type { KeyboardEvent } from 'react';

import type { TextSize } from '../../app/preferences';
import { TEXT_SIZES, usePreferences } from '../../app/preferences';
import type { ThemePreference } from '../../app/theme';
import { useOptionalTheme } from '../../app/theme';

/**
 * Radio-group keys (WAI-ARIA): ←/↑ and →/↓ pick the previous or next option (wrapping), Home and
 * End the first and last, and focus follows. With `tabIndex` on the checked option only, the
 * group is one Tab stop.
 */
function radioKeys<T extends string>(
  event: KeyboardEvent<HTMLElement>,
  values: readonly T[],
  value: T,
  onChange: (value: T) => void,
) {
  const index = values.indexOf(value);
  const next =
    event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? values[(index + 1) % values.length]
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? values[(index - 1 + values.length) % values.length]
        : event.key === 'Home'
          ? values[0]
          : event.key === 'End'
            ? values.at(-1)
            : undefined;
  if (next === undefined) return;
  event.preventDefault();
  onChange(next);
  event.currentTarget.querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus();
}

const pill =
  'h-7 flex-1 cursor-default whitespace-nowrap rounded-full px-3 text-xs text-fg-muted transition-colors hover:text-fg aria-checked:bg-surface-raised aria-checked:font-medium aria-checked:text-fg aria-checked:shadow-sm';

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testId: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
      onKeyDown={(event) =>
        radioKeys(
          event,
          options.map((option) => option.value),
          value,
          onChange,
        )
      }
      className="flex max-w-sm flex-wrap items-center gap-0.5 rounded-2xl bg-sunken p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          data-value={option.value}
          onClick={() => onChange(option.value)}
          className={pill}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Each size's name and the size its "A" is drawn at, so the buttons preview the scale. */
const TEXT_SIZE_OPTIONS: Record<TextSize, { label: string; preview: number }> = {
  'very-small': { label: 'Very small', preview: 10 },
  small: { label: 'Small', preview: 12 },
  medium: { label: 'Medium', preview: 14 },
  large: { label: 'Large', preview: 16 },
  'very-large': { label: 'Very large', preview: 18 },
};

/**
 * Settings → Appearance → Text size (styles/index.css swaps the type scale). Five "A"s from
 * small to large keep the control narrow enough for the sidebar at any size; the chosen
 * size is named beside them.
 */
export function TextSizeControl() {
  const textSize = usePreferences((s) => s.textSize);
  const setTextSize = usePreferences((s) => s.setTextSize);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div
        role="radiogroup"
        aria-label="Text size"
        data-testid="preference-text-size"
        onKeyDown={(event) => radioKeys(event, TEXT_SIZES, textSize, setTextSize)}
        className="flex max-w-full min-w-0 items-center gap-0.5 rounded-full bg-sunken p-0.5"
      >
        {TEXT_SIZES.map((size) => {
          const { label, preview } = TEXT_SIZE_OPTIONS[size];
          return (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={textSize === size}
              tabIndex={textSize === size ? 0 : -1}
              aria-label={label}
              title={label}
              data-value={size}
              onClick={() => setTextSize(size)}
              // Drawn at fixed sizes on purpose: the preview must not change with the setting.
              style={{ fontSize: preview, lineHeight: 1 }}
              className="flex h-8 w-8 min-w-6 shrink cursor-default items-center justify-center rounded-full font-medium text-fg-muted transition-colors hover:text-fg aria-checked:bg-surface-raised aria-checked:text-fg aria-checked:shadow-sm"
            >
              A
            </button>
          );
        })}
      </div>
      <span data-testid="text-size-name" className="text-xs text-fg-muted">
        {TEXT_SIZE_OPTIONS[textSize].label}
        {textSize === 'medium' && ' (default)'}
      </span>
    </div>
  );
}

const THEMES: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Settings → Appearance → Theme (the top bar's toggle sets it too). */
export function ThemeControl() {
  const theme = useOptionalTheme();
  if (!theme) return null;
  const { preference, setPreference } = theme;
  return (
    <Choice
      label="Theme"
      testId="preference-theme"
      value={preference}
      onChange={setPreference}
      options={THEMES}
    />
  );
}
