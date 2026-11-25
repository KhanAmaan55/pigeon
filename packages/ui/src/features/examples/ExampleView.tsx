import type { ExampleBody, ProjectExample, ProjectSession, ResponseExample } from '@pigeon/core';
import { decodeBase64, exampleBodyFileName, exampleDirectory } from '@pigeon/formats';
import { Bookmark, Copy, FileJson, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Group, Panel } from 'react-resizable-panels';

import { CodeEditor } from '../../components/CodeEditor';
import { KeyValueTable } from '../../components/KeyValueTable';
import { ResizeHandle } from '../../components/ResizeHandle';
import type { Tone } from '../../components/ui';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../components/ui';
import { formatBytes, formatDuration } from '../../lib/format';
import { useProjectState } from '../../stores/AppStoreProvider';
import type { ProjectStore } from '../../stores/project-store';
import { JsonSchemaActions } from '../compare/JsonSchemaActions';
import { CopyButton } from '../response-viewer/CopyButton';
import { HeadersTable } from '../response-viewer/HeadersTable';
import { chipClass } from '../response-viewer/StatusLine';
import { ExampleRequestPanel, prettyJson } from './ExampleRequestPanel';

/** Where an example's files live (for display): `examples/…/<request>/<fileKey>.example.json`. */
export function exampleFilePath(
  session: ProjectSession,
  requestId: string,
  example: Pick<ProjectExample, 'fileKey'>,
): string {
  const requestPath = session.itemFilePath(requestId) ?? '';
  const directory = requestPath.slice(0, requestPath.lastIndexOf('/'));
  const request = session.findRequest(requestId);
  return `${exampleDirectory(directory, request?.fileKey ?? '')}/${example.fileKey}.example.json`;
}

/**
 * A saved example (docs/ui-ux.md §3.6), laid out like the request screen: the original request
 * (read-only URL bar and Params / Headers / Body) on top, the saved response (status, Body /
 * Headers) below, in a resizable split. **Edit** makes the name, status, response headers and
 * body editable. Edits are in-memory changes of the request, like any other edit; Save for
 * Commit writes the example files.
 */
export function ExampleView({
  session,
  store,
  exampleId,
}: {
  session: ProjectSession;
  store: ProjectStore;
  exampleId: string;
}) {
  useProjectState((s) => s.model, null);
  const readOnly = useProjectState((s) => s.readOnly, false);
  const [editing, setEditing] = useState(false);
  const found = session.findExample(exampleId);
  if (!found) return null;
  const { request, example } = found;
  const canEdit = editing && !readOnly;
  const bodyFile = exampleBodyFileName(example);
  const filePath = `${exampleFilePath(session, request.id, example)}${bodyFile ? ` · ${bodyFile}` : ' · no body'}`;

  const response = (
    <ExampleResponse
      example={example}
      editable={canEdit}
      onChange={(patch) =>
        session.apply({
          type: 'updateExample',
          id: example.id,
          patch: { response: { ...example.response, ...patch } },
        })
      }
    />
  );

  return (
    <div data-testid="example-view" className="flex min-h-0 flex-1 flex-col bg-bg">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-4 py-2">
        <Bookmark size={14} className="shrink-0 text-fg-muted" aria-hidden />
        {canEdit ? (
          <NameInput
            name={example.name}
            onRename={(name) => session.apply({ type: 'renameExample', id: example.id, name })}
          />
        ) : (
          <h2 data-testid="example-name" className="min-w-0 truncate text-sm font-semibold">
            {example.name}
          </h2>
        )}
        <span className="shrink-0 text-xs text-fg-muted">of {request.name}</span>
        <span
          data-testid="example-file"
          title={filePath}
          className="flex min-w-0 flex-1 items-center gap-1 font-mono text-[11px] text-fg-muted/80"
        >
          <FileJson size={12} className="shrink-0" aria-hidden />
          <span className="truncate">{filePath}</span>
        </span>
        <div className="ml-auto flex items-center gap-1">
          <JsonSchemaActions session={session} exampleId={example.id} testIdPrefix="example" />
          <ToolbarButton
            testId="example-edit-toggle"
            pressed={editing}
            disabled={readOnly}
            onClick={() => setEditing(!editing)}
            icon={<Pencil aria-hidden />}
          >
            {editing ? 'Done' : 'Edit'}
          </ToolbarButton>
          <ToolbarButton
            testId="example-duplicate"
            disabled={readOnly}
            onClick={() => {
              const newId = crypto.randomUUID();
              session.apply({ type: 'duplicateExample', id: example.id, newId });
              store.getState().openTab(newId, { pin: true });
            }}
            icon={<Copy aria-hidden />}
          >
            Duplicate
          </ToolbarButton>
          <ToolbarButton
            testId="example-delete"
            disabled={readOnly}
            onClick={() => {
              store.getState().closeTab(example.id);
              session.apply({ type: 'deleteExample', id: example.id });
            }}
            icon={<Trash2 aria-hidden />}
          >
            Delete
          </ToolbarButton>
        </div>
      </header>

      {example.request ? (
        <Group orientation="vertical" data-testid="example-split" className="min-h-0 flex-1">
          <Panel id="example-request-pane" defaultSize="38" minSize="15">
            <ExampleRequestPanel request={example.request} />
          </Panel>
          <ResizeHandle direction="vertical" testId="example-resize-handle" />
          <Panel id="example-response-pane" defaultSize="62" minSize="15">
            {response}
          </Panel>
        </Group>
      ) : (
        <>
          <p
            data-testid="example-no-request"
            className="shrink-0 border-b border-border px-4 py-2 text-xs text-fg-muted"
          >
            This example has no original request saved with it.
          </p>
          <div className="flex min-h-0 flex-1 flex-col">{response}</div>
        </>
      )}
    </div>
  );
}

function statusTone(code: number): Exclude<Tone, 'accent'> {
  if (code >= 500) return 'fail';
  if (code >= 400) return 'warn';
  if (code >= 300) return 'info';
  if (code >= 200) return 'pass';
  return 'neutral';
}

function bodySize(body: ExampleBody): number | undefined {
  if (body.kind === 'text') return new TextEncoder().encode(body.text).byteLength;
  if (body.kind === 'binary') return decodeBase64(body.base64).byteLength;
  return undefined;
}

function Divider() {
  return <span aria-hidden className="h-3 w-px shrink-0 bg-border" />;
}

/**
 * The saved response, like the response panel: a status line (status chip, time when saved,
 * size), then Body (default) / Headers tabs. Editable when `editable`.
 */
function ExampleResponse({
  example,
  editable,
  onChange,
}: {
  example: ProjectExample;
  editable: boolean;
  onChange: (patch: Partial<ResponseExample>) => void;
}) {
  const { response } = example;
  const [tab, setTab] = useState('body');
  const size = useMemo(() => bodySize(response.body), [response.body]);
  const time = response.responseTimeMs;

  return (
    <section
      aria-label="Response"
      data-testid="example-response"
      className="flex h-full min-h-0 flex-col bg-surface"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2.5 border-b border-border px-4 py-2 text-xs">
        <span className="font-semibold text-fg">Response</span>
        {editable ? (
          <>
            <Input
              size="sm"
              mono
              aria-label="Status code"
              data-testid="example-code"
              type="number"
              min={100}
              max={999}
              value={response.code}
              onChange={(event) => {
                const code = Number(event.target.value);
                if (Number.isInteger(code) && code >= 0) onChange({ code });
              }}
              className="max-w-20"
            />
            <Input
              size="sm"
              aria-label="Status text"
              data-testid="example-status"
              value={response.status}
              onChange={(event) => onChange({ status: event.target.value })}
              className="max-w-48"
            />
          </>
        ) : (
          <span data-testid="example-status-line" className={chipClass(statusTone(response.code))}>
            {`${response.code} ${response.status}`.trim()}
          </span>
        )}
        {typeof time === 'number' && (
          <span className="text-fg-muted">
            Time{' '}
            <span data-testid="example-time" className="font-mono text-fg">
              {formatDuration(time)}
            </span>
          </span>
        )}
        {size !== undefined && (
          <>
            {typeof time === 'number' && <Divider />}
            <span className="text-fg-muted">
              Size{' '}
              <span
                data-testid="example-size"
                title={`${size.toLocaleString('en-US')} bytes`}
                className="font-mono text-fg"
              >
                {formatBytes(size)}
              </span>
            </span>
          </>
        )}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1.5">
          <TabsList aria-label="Response sections" className="min-w-0 overflow-x-auto">
            <TabsTrigger value="body" data-testid="example-body-tab">
              Body
            </TabsTrigger>
            <TabsTrigger value="headers" data-testid="example-headers-tab">
              Headers
              <Badge data-testid="example-headers-count">{response.headers.length}</Badge>
            </TabsTrigger>
          </TabsList>
          {tab === 'body' && response.body.kind === 'text' && (
            <CopyButton
              text={response.body.text}
              label="Copy body"
              testId="example-body-copy"
              icon={<Copy size={12} aria-hidden />}
              className="ml-auto"
            >
              Copy
            </CopyButton>
          )}
        </div>
        <TabsContent
          value="body"
          data-testid="example-body"
          className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
        >
          <BodyEditor
            body={response.body}
            editable={editable}
            onChange={(body) => onChange({ body })}
          />
        </TabsContent>
        {/* Always mounted (hidden when inactive): the headers are part of the view's text. */}
        <TabsContent
          forceMount
          value="headers"
          data-testid="example-headers"
          className="flex min-h-0 flex-1 flex-col overflow-auto data-[state=inactive]:hidden"
        >
          {editable ? (
            <div className="p-3">
              <KeyValueTable
                label="Example headers"
                testId="example-headers-table"
                rows={response.headers}
                onChange={(headers) => onChange({ headers })}
              />
            </div>
          ) : (
            <HeadersTable
              headers={response.headers.map((header) => [header.key, header.value])}
              restricted={false}
            />
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function BodyEditor({
  body,
  editable,
  onChange,
}: {
  body: ExampleBody;
  editable: boolean;
  onChange: (body: ExampleBody) => void;
}) {
  const format = body.kind === 'text' ? body.format : 'text';
  const text = body.kind === 'text' ? body.text : '';
  // Read-only JSON is re-indented for reading; editing works on the stored text.
  const shown = useMemo(
    () => (!editable && format === 'json' ? prettyJson(text) : text),
    [editable, format, text],
  );
  if (body.kind === 'binary') {
    return (
      <p data-testid="example-body-binary" className="px-4 py-3 text-xs text-fg-muted">
        Binary body, {formatBytes(decodeBase64(body.base64).byteLength)} (kept byte for byte).
      </p>
    );
  }
  if (body.kind === 'none' && !editable) {
    return <EmptyState data-testid="example-body-empty" title="No body" />;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col p-2">
      <CodeEditor
        key={editable ? 'edit' : 'view'}
        value={shown}
        onChange={
          editable
            ? (value) =>
                onChange(value === '' ? { kind: 'none' } : { kind: 'text', text: value, format })
            : undefined
        }
        readOnly={!editable}
        language={format}
        lint={editable && format === 'json'}
        folding
        search
        ariaLabel="Example body"
        testId="example-body-editor"
        className="min-h-0 flex-1"
      />
    </div>
  );
}

function ToolbarButton({
  testId,
  onClick,
  icon,
  children,
  disabled = false,
  pressed,
}: {
  testId: string;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid={testId}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      icon={icon}
      className="aria-pressed:bg-hover aria-pressed:text-fg"
    >
      {children}
    </Button>
  );
}

/** Renames on Enter or blur (the example's files are renamed with it on commit). */
function NameInput({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const commit = () => {
    if (value.trim() !== '' && value !== name) onRename(value.trim());
    else setValue(name);
  };
  return (
    <Input
      size="sm"
      aria-label="Example name"
      data-testid="example-name-input"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setValue(name);
      }}
      className="max-w-64 font-semibold"
    />
  );
}
