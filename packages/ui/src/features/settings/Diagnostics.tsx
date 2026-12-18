import type { Capabilities } from '@pigeon/platform';

import { OS_LABELS, PLATFORM_KIND_LABELS } from '../../app/platformLabels';
import { useCapabilities, usePlatform } from '../../app/PlatformProvider';
import { Callout } from '../../components/ui';
import { useAppStore } from '../../stores/AppStoreProvider';
import { secretBackendLabel } from './SecretsSettings';

/** Settings → About: platform kind, OS, where secrets live and every capability value. */
export function Diagnostics() {
  const platform = usePlatform();
  // The secret store settles its backend when a project opens (keychain or its fallback).
  useAppStore((s) => s.project);
  const secrets = platform.secrets;
  const capabilities = Object.entries(useCapabilities()) as Array<
    [keyof Capabilities, Capabilities[keyof Capabilities]]
  >;

  return (
    <div data-testid="diagnostics-panel" className="@container text-sm">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 @xs:grid-cols-[auto_1fr]">
        <Row
          name="Platform"
          value={PLATFORM_KIND_LABELS[platform.kind]}
          testId="diagnostics-kind"
        />
        <Row name="OS" value={OS_LABELS[platform.os]} testId="diagnostics-os" />
        <Row
          name="Secrets"
          value={`${secrets.backend}: ${secretBackendLabel(secrets.backend, platform.os)}`}
          testId="diagnostics-secrets"
        />
      </dl>
      {secrets.notice && (
        <Callout
          tone="warn"
          data-testid="diagnostics-secrets-notice"
          role="status"
          className="mt-3"
        >
          {secrets.notice}
        </Callout>
      )}
      <details className="mt-4">
        <summary className="cursor-default text-xs font-medium text-fg-muted select-none">
          Capabilities
        </summary>
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 rounded-lg @xs:grid-cols-[auto_1fr] bg-sunken p-3 font-mono text-xs">
          {capabilities.map(([name, value]) => (
            <Row key={name} name={name} value={String(value)} testId={`capability-${name}`} />
          ))}
        </dl>
      </details>
    </div>
  );
}

function Row({ name, value, testId }: { name: string; value: string; testId: string }) {
  return (
    <>
      <dt className="text-fg-muted [overflow-wrap:anywhere]">{name}</dt>
      <dd
        data-testid={testId}
        className="min-w-0 [overflow-wrap:anywhere] not-last:mb-1 @xs:not-last:mb-0"
      >
        {value}
      </dd>
    </>
  );
}
