import { Switch } from '../../components/ui';
import { useAppStore, useProjectState } from '../../stores/AppStoreProvider';

/**
 * Settings → This project → whether its pre-request scripts run on send (on by default; kept in
 * the project's local state, so it is a per-machine choice).
 */
export function RunScriptsControl({ id }: { id: string }) {
  const project = useAppStore((s) => s.project);
  const enabled = useProjectState((s) => s.scriptsEnabled, true);
  if (!project) return null;
  return (
    <span data-testid="script-settings">
      <Switch
        id={id}
        data-testid="preference-run-scripts"
        checked={enabled}
        onChange={(event) => project.store.getState().setScriptsEnabled(event.target.checked)}
      />
    </span>
  );
}
