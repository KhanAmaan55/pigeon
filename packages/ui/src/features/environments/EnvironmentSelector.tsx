import { Check, ChevronDown, Layers } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';

import { cx, menu } from '../../components/ui';
import { useAppStore, useProjectState } from '../../stores/AppStoreProvider';
import { useCommand } from '../command-palette/CommandsProvider';

/** Environment selector in the top bar, per project (persisted in its local state). */
export function EnvironmentSelector() {
  const project = useAppStore((s) => s.project);
  const model = useProjectState((s) => s.model, null);
  const selected = useProjectState((s) => s.selectedEnvironmentId, null);
  const [open, setOpen] = useState(false);

  // Cmd/Ctrl+E opens the quick switcher (docs/ui-ux.md §4).
  useCommand('environment.switch', project ? () => setOpen(true) : undefined);

  const environments = model?.environments.filter((e) => !e.broken) ?? [];
  const current = environments.find((e) => e.id === selected);
  const item = (id: string | null, label: string) => (
    <DropdownMenu.Item
      key={id ?? 'none'}
      data-testid="environment-option"
      onSelect={() => project?.session.selectEnvironment(id)}
      className={menu.item}
    >
      <Check className={selected === id ? 'text-accent-text!' : 'invisible'} aria-hidden />
      {label}
    </DropdownMenu.Item>
  );
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger asChild>
        {/* A noticeable pill (PIGN-064): lavender with a live dot when an environment is
            selected, a dashed outline inviting a choice when none is. */}
        <button
          type="button"
          disabled={!project}
          data-testid="environment-selector"
          data-selected={current ? 'true' : undefined}
          title="Environment (Ctrl/⌘ E)"
          className={cx(
            'inline-flex h-8 max-w-60 shrink-0 cursor-default items-center gap-2 rounded-full border pr-2.5 pl-3 text-base transition-colors disabled:pointer-events-none disabled:opacity-50',
            current
              ? 'border-accent/45 bg-selected font-semibold text-accent-text shadow-sm hover:bg-selected/70'
              : 'border-dashed border-border-strong bg-sunken font-medium text-fg-muted hover:bg-hover hover:text-fg',
          )}
        >
          <span className="relative flex shrink-0" aria-hidden>
            <Layers className="size-4" />
            {current && (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-pass ring-2 ring-selected" />
            )}
          </span>
          <span className="min-w-0 truncate">{current?.name ?? 'No environment'}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={menu.content}>
          {item(null, 'No environment')}
          {environments.length > 0 && <DropdownMenu.Separator className={menu.separator} />}
          {environments.map((environment) => item(environment.id, environment.name))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
