import type { RequestExample } from '@pigeon/core';
import { buildRequestUrl } from '@pigeon/core';
import type { ProjectBody, ProjectKeyValue } from '@pigeon/formats';
import { beautifyJson } from '@pigeon/formats';
import type { ReactNode } from 'react';

import { CodeEditor } from '../../components/CodeEditor';
import {
  Badge,
  EmptyState,
  SectionLabel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../components/ui';
import { useVariableScopes, VariableInput } from '../../components/VariableInput';
import { methodColorClass } from '../request-editor/methods';

/** Bodies above this stay as stored instead of being re-indented (like the response's Pretty). */
const PRETTY_LIMIT = 2 * 1024 * 1024;

/** JSON re-indented for reading; anything else (or invalid JSON, `{{vars}}`) as stored. */
export function prettyJson(text: string): string {
  if (text.length > PRETTY_LIMIT) return text;
  return beautifyJson(text) ?? text;
}

const BODY_MODES: Record<ProjectBody['mode'], string> = {
  none: 'none',
  raw: 'raw',
  urlencoded: 'x-www-form-urlencoded',
  formdata: 'form-data',
  file: 'binary',
  graphql: 'GraphQL',
};

const filled = (rows: readonly ProjectKeyValue[]) =>
  rows.filter((row) => !row.disabled && (row.key.trim() !== '' || row.value !== '')).length;

/**
 * The example's `originalRequest`, read-only, laid out like the request editor (docs/ui-ux.md
 * §3.6): the URL bar (method + URL, no Send) and Params / Headers / Body tabs. Values are shown
 * exactly as stored in the example file — nothing is masked.
 */
export function ExampleRequestPanel({ request }: { request: RequestExample }) {
  const url = request.url.raw || buildRequestUrl(request.url);
  const paramCount = filled(request.url.query) + filled(request.url.pathVariables);
  const headerCount = filled(request.headers);
  const withBody = request.body.mode !== 'none';

  return (
    <section
      aria-label="Original request"
      data-testid="example-original-request"
      className="flex h-full min-h-0 flex-col bg-bg"
    >
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2.5">
        <div className="flex h-10 min-w-0 flex-1 items-center rounded-full border border-border bg-sunken">
          <span
            data-testid="example-request-method"
            className={`shrink-0 pr-3 pl-4 font-mono text-sm font-semibold ${methodColorClass(request.method)}`}
          >
            {request.method}
          </span>
          <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
          <VariableInput
            readOnly
            aria-label="Original request URL"
            data-testid="example-request-url"
            value={url}
            onChange={() => {}}
            spellCheck={false}
            className="h-9 min-w-0 rounded-r-full bg-transparent px-3 font-mono text-base text-fg focus:outline-none focus-visible:outline-none"
          />
        </div>
      </div>
      <Tabs defaultValue="params" className="flex min-h-0 flex-1 flex-col">
        <TabsList aria-label="Original request sections" className="shrink-0 flex-wrap px-3 pb-1.5">
          <CountTab value="params" count={paramCount} testId="example-request-params-tab">
            Params
          </CountTab>
          <CountTab value="headers" count={headerCount} testId="example-request-headers-tab">
            Headers
          </CountTab>
          <CountTab value="body" testId="example-request-body-tab">
            Body
            {withBody && (
              <span aria-label="(has body)" className="size-1.5 rounded-full bg-accent" />
            )}
          </CountTab>
        </TabsList>
        <TabsContent value="params" className="min-h-0 flex-1 overflow-auto">
          <KeyValueRows
            label="Query parameters"
            testId="example-request-params"
            rows={request.url.query}
            empty="No query parameters"
          />
          {request.url.pathVariables.length > 0 && (
            <>
              <SectionLabel className="px-4 pt-4 pb-1.5 text-xs text-fg-muted">
                Path variables
              </SectionLabel>
              <KeyValueRows
                label="Path variables"
                testId="example-request-path-variables"
                rows={request.url.pathVariables}
                empty="No path variables"
              />
            </>
          )}
        </TabsContent>
        <TabsContent value="headers" className="min-h-0 flex-1 overflow-auto">
          <KeyValueRows
            label="Request headers"
            testId="example-request-headers"
            rows={request.headers}
            empty="No headers"
          />
        </TabsContent>
        <TabsContent value="body" className="flex min-h-0 flex-1 flex-col overflow-auto">
          <RequestBody body={request.body} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function CountTab({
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

/** Key / value rows as stored; disabled rows are dimmed and struck through. */
function KeyValueRows({
  label,
  testId,
  rows,
  empty,
}: {
  label: string;
  testId: string;
  rows: readonly ProjectKeyValue[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <EmptyState data-testid={`${testId}-empty`} title={empty} className="p-6" />;
  }
  return (
    <table
      aria-label={label}
      data-testid={testId}
      className="w-full table-fixed border-collapse text-sm"
    >
      <thead>
        <tr className="border-b border-border text-left text-xs font-medium text-fg-muted">
          <th className="w-1/3 px-4 py-1.5 font-medium">Key</th>
          <th className="px-4 py-1.5 font-medium">Value</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr
            key={index}
            data-testid={`${testId}-row`}
            data-disabled={row.disabled || undefined}
            title={row.disabled ? 'Disabled: not sent' : undefined}
            className={`border-b border-border/60 align-top transition-colors hover:bg-hover/50 ${
              row.disabled ? 'text-fg-muted line-through opacity-60' : ''
            }`}
          >
            <td className="px-4 py-1.5 font-mono break-all text-fg-muted">{row.key}</td>
            <td className="px-4 py-1.5 font-mono break-all whitespace-pre-wrap">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RequestBody({ body }: { body: ProjectBody }) {
  const mode = (
    <p
      data-testid="example-request-body-mode"
      className="shrink-0 px-4 pt-1 pb-2 text-xs text-fg-muted"
    >
      {BODY_MODES[body.mode]}
      {body.mode === 'raw' && ` · ${body.language.toUpperCase()}`}
    </p>
  );
  switch (body.mode) {
    case 'none':
      return <EmptyState data-testid="example-request-body-empty" title="No body" />;
    case 'raw':
      return (
        <>
          {mode}
          <div className="flex min-h-0 flex-1 flex-col px-3 pb-3">
            <BodyEditor
              value={body.language === 'json' ? prettyJson(body.raw) : body.raw}
              language={body.language}
              label="Original request body"
              testId="example-request-body"
            />
          </div>
        </>
      );
    case 'urlencoded':
    case 'formdata':
      return (
        <>
          {mode}
          <KeyValueRows
            label="Original request body"
            testId="example-request-body-params"
            rows={body.params.map((param) =>
              'kind' in param && param.kind === 'file'
                ? { ...param, value: [param.src ?? ''].flat().join(', ') }
                : param,
            )}
            empty="No fields"
          />
        </>
      );
    case 'file':
      return (
        <>
          {mode}
          <p className="px-4 font-mono text-sm break-all">{body.src || 'No file selected'}</p>
        </>
      );
    case 'graphql':
      return (
        <>
          {mode}
          <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3">
            <BodyEditor
              value={body.query}
              language="graphql"
              label="Original GraphQL query"
              testId="example-request-body"
            />
            {body.variables.trim() !== '' && (
              <>
                <SectionLabel className="px-1 text-xs text-fg-muted">Variables</SectionLabel>
                <BodyEditor
                  value={prettyJson(body.variables)}
                  language="json"
                  label="Original GraphQL variables"
                  testId="example-request-variables"
                />
              </>
            )}
          </div>
        </>
      );
  }
}

function BodyEditor({
  value,
  language,
  label,
  testId,
}: {
  value: string;
  language: 'json' | 'xml' | 'html' | 'javascript' | 'graphql' | 'text';
  label: string;
  testId: string;
}) {
  const variables = useVariableScopes();
  return (
    <div className="flex min-h-24 flex-1 flex-col">
      <CodeEditor
        variables={variables}
        value={value}
        readOnly
        language={language}
        folding
        search
        ariaLabel={label}
        testId={testId}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
