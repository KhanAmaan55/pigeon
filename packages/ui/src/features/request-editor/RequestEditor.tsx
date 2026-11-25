import { ChevronDown, Send, X } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useEffect, useRef } from 'react';

import { hasBody, hasScripts, usableAuth } from '@pigeon/core';
import { isCurlCommand } from '@pigeon/formats';

import { usePlatform } from '../../app/PlatformProvider';
import { Badge, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui';
import { VariableInput } from '../../components/VariableInput';
import { useAppStore, useProjectState } from '../../stores/AppStoreProvider';
import { takeUrlFocus } from '../explorer/actions';
import { AuthTab } from './AuthTab';
import { ScriptsTab } from './ScriptsTab';
import { BodyTab } from './BodyTab';
import { CodePanel } from './CodePanel';
import { HeadersTab } from './HeadersTab';
import { methodColorClass } from './methods';
import { ParamsTab } from './ParamsTab';
import { useScratchRequest } from './ScratchRequestProvider';
import { SettingsTab } from './SettingsTab';
import { useCommand } from '../command-palette/CommandsProvider';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/** URL bar and Params / Headers / Body / Settings tabs for the scratch request (docs/ui-ux.md §3.3). */
export function RequestEditor() {
  const method = useScratchRequest((s) => s.request.method);
  const url = useScratchRequest((s) => s.request.url.raw);
  const auth = useScratchRequest((s) => s.request.auth);
  const scripts = useScratchRequest((s) => s.scripts);
  const hasScriptsTab = scripts !== null;
  // Re-render with the model so the indicator follows script edits.
  useProjectState((s) => s.model, null);
  const withScripts = scripts !== null && hasScripts(scripts.read());
  const withBody = useScratchRequest((s) => hasBody(s.request.body));
  const sending = useScratchRequest((s) => s.status === 'sending');
  const setMethod = useScratchRequest((s) => s.setMethod);
  const setUrl = useScratchRequest((s) => s.setUrl);
  const applyCurl = useScratchRequest((s) => s.applyCurl);
  const notify = useAppStore((s) => s.notify);
  const paramCount = useScratchRequest(
    (s) =>
      s.request.url.query.filter((p) => !p.disabled && (p.key !== '' || p.value !== '')).length,
  );
  const headerCount = useScratchRequest(
    (s) => s.request.headers.filter((h) => !h.disabled && h.key.trim() !== '').length,
  );
  const requestId = useScratchRequest((s) => s.request.id);
  const urlRef = useRef<HTMLInputElement>(null);
  const send = useScratchRequest((s) => s.send);
  const cancel = useScratchRequest((s) => s.cancel);
  const shortcut = usePlatform().os === 'macos' ? '⌘↵' : 'Ctrl+Enter';

  // A request just created with "New request" starts with the URL focused.
  // After the current event settles: a closing menu or dialog may still move focus.
  useEffect(() => {
    // Not cancelled on cleanup: StrictMode's second effect run would no longer see the request.
    if (takeUrlFocus(requestId)) setTimeout(() => urlRef.current?.focus(), 0);
  }, [requestId]);

  // Palette entries; the keys themselves are handled here (Cmd/Ctrl+Enter in the editor, Esc).
  useCommand('request.send', () => void send());
  useCommand('request.cancel', sending ? cancel : undefined);
  // Cmd/Ctrl+L (docs/ui-ux.md §4).
  useCommand('url.focus', () => {
    urlRef.current?.focus();
    urlRef.current?.select();
  });

  // Esc cancels the in-flight request, unless something else (a menu, a dialog) handled it.
  useEffect(() => {
    if (!sending) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      cancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sending, cancel]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div
      data-testid="request-editor"
      className="flex h-full min-h-0 flex-col"
      onKeyDown={onKeyDown}
    >
      <form
        aria-label="Request"
        className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-border bg-sunken transition-colors hover:border-border-strong focus-within:border-accent focus-within:bg-bg focus-within:ring-3 focus-within:ring-focus">
          <span className="relative inline-flex h-full shrink-0">
            <select
              aria-label="Method"
              data-testid="method-select"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
              className={`h-full cursor-default appearance-none rounded-l-full bg-transparent pr-7 pl-4 font-mono text-sm font-semibold focus:outline-none focus-visible:outline-none ${methodColorClass(method)}`}
            >
              {(METHODS.includes(method) ? METHODS : [method, ...METHODS]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-fg-muted"
            />
          </span>
          <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
          <VariableInput
            ref={urlRef}
            aria-label="URL"
            data-testid="url-input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onPaste={(event) => {
              // A pasted cURL command fills the whole request (PIGN-050).
              const text = event.clipboardData.getData('text/plain');
              if (!isCurlCommand(text)) return;
              event.preventDefault();
              const warnings = applyCurl(text);
              if (warnings === null) return notify('This cURL command has no URL.');
              notify(
                warnings.length === 0
                  ? 'Request filled from the cURL command.'
                  : `Request filled from the cURL command. ${warnings.join(' ')}`,
              );
            }}
            placeholder="Enter a URL or paste a cURL command"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            className="h-9 min-w-0 rounded-r-full px-3 font-mono text-base text-fg placeholder:text-fg-muted focus:outline-none focus-visible:outline-none"
          />
        </div>
        {/*
          Distinct keys: reusing one element would let a Cancel click that settles the request
          synchronously turn into a submit (and a new send) before its default action runs.
        */}
        {sending ? (
          <Button
            key="cancel"
            className="h-10 px-5"
            data-testid="cancel-button"
            title="Cancel (Esc)"
            onClick={cancel}
            icon={<X aria-hidden />}
          >
            Cancel
          </Button>
        ) : (
          <Button
            key="send"
            type="submit"
            variant="primary"
            className="h-10 px-5"
            data-testid="send-button"
            title={`Send (${shortcut})`}
            icon={<Send aria-hidden />}
          >
            Send
          </Button>
        )}
      </form>
      <Tabs defaultValue="params" className="flex min-h-0 flex-1 flex-col">
        <TabsList aria-label="Request sections" className="shrink-0 flex-wrap px-3 pb-1.5">
          <TabTrigger value="params" count={paramCount} testId="params-tab">
            Params
          </TabTrigger>
          <TabTrigger value="auth" testId="auth-tab">
            Auth
            {usableAuth(auth) && auth?.type !== 'noauth' && (
              <span
                data-testid="auth-tab-indicator"
                aria-label="(has auth)"
                className="size-1.5 rounded-full bg-accent"
              />
            )}
          </TabTrigger>
          <TabTrigger value="headers" count={headerCount} testId="headers-tab">
            Headers
          </TabTrigger>
          <TabTrigger value="body" testId="body-tab">
            Body
            {withBody && (
              <span
                data-testid="body-tab-indicator"
                aria-label="(has body)"
                className="size-1.5 rounded-full bg-accent"
              />
            )}
          </TabTrigger>
          {hasScriptsTab && (
            <TabTrigger value="scripts" testId="scripts-tab">
              Scripts
              {withScripts && (
                <span
                  data-testid="scripts-tab-indicator"
                  aria-label="(has scripts)"
                  className="size-1.5 rounded-full bg-accent"
                />
              )}
            </TabTrigger>
          )}
          <TabTrigger value="settings" testId="settings-tab">
            Settings
          </TabTrigger>
          <TabTrigger value="code" testId="code-tab">
            Code
          </TabTrigger>
        </TabsList>
        <TabsContent value="params" className="min-h-0 flex-1 overflow-auto">
          <ParamsTab />
        </TabsContent>
        <TabsContent value="auth" className="min-h-0 flex-1 overflow-auto">
          <AuthTab />
        </TabsContent>
        <TabsContent value="headers" className="min-h-0 flex-1 overflow-auto">
          <HeadersTab />
        </TabsContent>
        <TabsContent value="body" className="flex min-h-0 flex-1 flex-col overflow-auto">
          <BodyTab />
        </TabsContent>
        {hasScriptsTab && (
          <TabsContent value="scripts" className="min-h-0 flex-1 overflow-auto">
            <ScriptsTab />
          </TabsContent>
        )}
        <TabsContent value="settings" className="min-h-0 flex-1 overflow-auto">
          <SettingsTab />
        </TabsContent>
        <TabsContent value="code" className="flex min-h-0 flex-1 flex-col">
          <CodePanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function TabTrigger({
  value,
  count,
  testId,
  children,
}: {
  value: string;
  count?: number;
  testId: string;
  children: ReactNode;
}) {
  return (
    <TabsTrigger value={value} data-testid={testId}>
      {children}
      {count !== undefined && count > 0 && (
        <Badge tone="accent" data-testid={`${testId}-count`} aria-label={`(${count})`}>
          {count}
        </Badge>
      )}
    </TabsTrigger>
  );
}
