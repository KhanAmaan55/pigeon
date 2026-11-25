/**
 * Code tab (PIGN-050): the request as a shell command (cURL, HTTPie, wget, PowerShell) or code in
 * one of twelve languages, syntax-highlighted in a read-only editor. Variables stay as `{{name}}`
 * unless "Resolve variables" is on; secret values and auth credentials are masked unless "Show
 * secrets" is on too.
 */

import { snippetRequest } from '@pigeon/core';
import { SNIPPET_GENERATORS, snippetGenerator } from '@pigeon/formats';
import { Copy, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';

import { CodeEditor } from '../../components/CodeEditor';
import { Callout, Checkbox, Select } from '../../components/ui';
import { useVariableScopes } from '../../components/VariableInput/VariablesContext';
import { CopyButton } from '../response-viewer/CopyButton';
import { useScratchRequest } from './ScratchRequestProvider';

const LANGUAGE_KEY = 'pigeon.snippetLanguage';

const GROUPS = [
  { group: 'shell', label: 'Shell' },
  { group: 'language', label: 'Languages' },
] as const;

function storedLanguage(): string {
  try {
    const stored = localStorage.getItem(LANGUAGE_KEY);
    return stored && snippetGenerator(stored) ? stored : 'curl';
  } catch {
    return 'curl';
  }
}

export function CodePanel() {
  const request = useScratchRequest((s) => s.request);
  const inheritedAuth = useScratchRequest((s) => s.inheritedAuth);
  const scopes = useVariableScopes();
  const [language, setLanguage] = useState(storedLanguage);
  const [resolve, setResolve] = useState(false);
  const [reveal, setReveal] = useState(false);

  const generator = snippetGenerator(language) ?? SNIPPET_GENERATORS[0]!;
  const { code, warnings, masked } = useMemo(() => {
    const inherited = request.auth ? undefined : inheritedAuth?.().auth;
    const source = snippetRequest(
      request,
      { scopes, ...(inherited ? { inheritedAuth: inherited } : {}) },
      { resolve, revealSecrets: reveal },
    );
    return {
      code: generator.generate(source.request),
      warnings: source.warnings,
      masked: source.masked,
    };
  }, [request, inheritedAuth, scopes, generator, resolve, reveal]);

  return (
    <div
      data-testid="code-panel"
      className="flex h-full min-h-0 flex-col gap-3 px-3 pt-2 pb-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="text-fg-muted">Language</span>
          <Select
            size="sm"
            data-testid="code-language"
            value={language}
            onChange={(event) => {
              setLanguage(event.target.value);
              try {
                localStorage.setItem(LANGUAGE_KEY, event.target.value);
              } catch {
                // Not remembered; fine.
              }
            }}
          >
            {GROUPS.map(({ group, label }) => (
              <optgroup key={group} label={label}>
                {SNIPPET_GENERATORS.filter((g) => g.group === group).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-fg">
          <Checkbox
            data-testid="code-resolve"
            checked={resolve}
            onChange={(event) => setResolve(event.target.checked)}
          />
          Resolve variables
        </label>
        <label className="flex items-center gap-1.5 text-fg">
          <Checkbox
            data-testid="code-reveal"
            checked={reveal}
            onChange={(event) => setReveal(event.target.checked)}
          />
          Show secrets
        </label>
        <CopyButton
          text={code}
          label="Copy code"
          testId="code-copy"
          icon={<Copy size={12} aria-hidden />}
          className="ml-auto"
        >
          Copy
        </CopyButton>
      </div>
      {(warnings.length > 0 || masked) && (
        <Callout tone="neutral" icon={null} className="shrink-0">
          <ul data-testid="code-notes" className="flex flex-col gap-1 text-xs text-fg-muted">
            {masked && (
              <li data-testid="code-masked">
                Secret values are shown as ••••••. Turn on “Show secrets” to include them.
              </li>
            )}
            {warnings.map((warning) => (
              <li key={warning} className="flex gap-1.5">
                <TriangleAlert size={12} className="mt-0.5 shrink-0 text-warn" aria-hidden />
                {warning}
              </li>
            ))}
          </ul>
        </Callout>
      )}
      <CodeEditor
        value={code}
        language={generator.language}
        readOnly
        wrap={false}
        ariaLabel="Code snippet"
        testId="code-snippet"
        className="flex-1"
      />
    </div>
  );
}
