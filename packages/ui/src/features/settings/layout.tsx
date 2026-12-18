import type { ReactNode } from 'react';
import { useId } from 'react';

/** Who a group of settings applies to, shown under its title. */
export type SettingsScope = { kind: 'app' } | { kind: 'project'; name: string } | { kind: 'info' };

const SCOPE_TEXT = {
  app: 'All projects on this machine',
  info: 'Read only',
};

/** A category of settings (docs/ui-ux.md §3.11): a card with a title, its scope and rows. */
export function SettingsGroup({
  id,
  icon,
  title,
  scope,
  children,
  testId,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  scope: SettingsScope;
  children: ReactNode;
  testId?: string;
}) {
  const titleId = useId();
  return (
    <section
      id={`settings-${id}`}
      aria-labelledby={titleId}
      data-testid={testId ?? `settings-group-${id}`}
      data-settings-group={id}
      className="px-3 pt-4"
    >
      <header className="mb-2 flex items-center gap-2 px-1">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-sunken text-fg-muted [&_svg]:size-3.5">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="text-sm font-semibold text-fg">
            {title}
          </h2>
          <p data-testid="settings-scope" className="truncate text-xs text-fg-muted">
            {scope.kind === 'project' ? (
              <>
                Only <span className="text-fg">“{scope.name}”</span>, on this machine
              </>
            ) : (
              SCOPE_TEXT[scope.kind]
            )}
          </p>
        </div>
      </header>
      <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-bg/40">
        {children}
      </div>
    </section>
  );
}

/**
 * One setting: its name and what it does, with its control beside it (`inline`, for switches)
 * or under it (`stacked`, for fields and longer content).
 */
export function SettingRow({
  title,
  description,
  control,
  layout = 'stacked',
  htmlFor,
  testId,
}: {
  title: string;
  description?: ReactNode;
  control: ReactNode;
  layout?: 'inline' | 'stacked';
  /** The control's id, so clicking the name focuses or toggles it. */
  htmlFor?: string;
  testId?: string;
}) {
  const name = htmlFor ? (
    <label htmlFor={htmlFor} className="text-sm font-medium text-fg">
      {title}
    </label>
  ) : (
    <div className="text-sm font-medium text-fg">{title}</div>
  );
  const text = description && (
    <div className="mt-0.5 text-xs leading-relaxed text-fg-muted">{description}</div>
  );
  return (
    <div data-testid={testId} data-setting={title} className="px-3 py-3">
      {layout === 'inline' ? (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            {name}
            {text}
          </div>
          <div className="pt-0.5">{control}</div>
        </div>
      ) : (
        <>
          {name}
          {text}
          <div className="mt-2.5">{control}</div>
        </>
      )}
    </div>
  );
}
