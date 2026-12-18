import { useCapabilities, usePlatform } from '../../app/PlatformProvider';
import { bindingLabel, COMMANDS } from '../command-palette/commands';

/** Commands with a shortcut, narrowed to those whose title or category contains `query`. */
export function shortcutCommands(query = '') {
  const needle = query.trim().toLowerCase();
  return COMMANDS.filter((c) => c.bindings.length > 0 || c.webBindings?.length).filter(
    (c) => needle === '' || `${c.title} ${c.category}`.toLowerCase().includes(needle),
  );
}

/**
 * Settings → Keyboard: every command's shortcuts for this platform (read-only for
 * now), with the alternatives browsers need where they keep a key for themselves. `query`
 * narrows them to commands whose title or category contains it.
 */
export function KeyboardSettings({ query = '' }: { query?: string }) {
  const mac = usePlatform().os === 'macos';
  const web = useCapabilities().transport === 'fetch';
  // A search that matched the category ("keyboard") rather than a command shows them all.
  const matching = shortcutCommands(query);
  const bound = matching.length > 0 ? matching : shortcutCommands();
  return (
    <div data-testid="keyboard-settings" className="text-sm">
      <table className="w-full text-xs" aria-label="Keyboard shortcuts">
        <thead className="sr-only">
          <tr>
            <th>Command</th>
            <th>Shortcut</th>
          </tr>
        </thead>
        <tbody>
          {bound.map((command) => {
            const primary = command.bindings.map((b) => bindingLabel(b, mac));
            const alternatives = (command.webBindings ?? []).map((b) => bindingLabel(b, mac));
            return (
              <tr
                key={command.id}
                data-testid="keyboard-binding"
                data-command={command.id}
                className="border-b border-border/40 last:border-b-0"
              >
                <td className="py-1.5 pr-3">{command.title}</td>
                {/* Each shortcut stays on one line; a narrow sidebar breaks between them. */}
                <td className="py-1.5 text-right font-mono text-fg-muted">
                  {(web && alternatives.length > 0
                    ? [...alternatives, ...primary.map((p) => `${p} (desktop)`)]
                    : [...primary, ...alternatives]
                  ).map((label, index) => (
                    <span key={label}>
                      {index > 0 && ' / '}
                      <span className="whitespace-nowrap">{label}</span>
                    </span>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-fg-muted">
        Open the command palette ({bindingLabel({ key: 'KeyK', mod: true }, mac)}) to run any
        command, with or without a shortcut.
      </p>
    </div>
  );
}
