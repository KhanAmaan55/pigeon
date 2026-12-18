import { PIGEON_VERSION } from '@pigeon/core';
import { ArrowDownCircle, RefreshCw } from 'lucide-react';

import { usePreferences } from '../../app/preferences';
import { useCapabilities, usePlatform } from '../../app/PlatformProvider';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Switch,
} from '../../components/ui';
import type { UpdateStatus } from './updates';
import { useUpdates } from './updates';

const updateOf = (status: UpdateStatus) =>
  status.kind === 'available' || status.kind === 'installing' || status.kind === 'error'
    ? status.update
    : undefined;

type NoteBlock = { kind: 'heading' | 'item' | 'text'; text: string };
type NoteSpan = { kind: 'text' | 'bold' | 'code'; text: string };

/**
 * Release notes are a CHANGELOG section (Markdown): headings, bullets (wrapped over several
 * lines) and paragraphs. Each block keeps its `**bold**` and `` `code` `` for `noteSpans`;
 * links become their text (the app opens only Pigeon's own pages).
 */
export function noteBlocks(notes: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  let open: NoteBlock | null = null;
  const unlink = (text: string) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (line === '') open = null;
    else if (heading) {
      blocks.push({ kind: 'heading', text: unlink(heading[1] ?? '') });
      open = null;
    } else if (item) {
      open = { kind: 'item', text: unlink(item[1] ?? '') };
      blocks.push(open);
    } else if (open) open.text += ` ${unlink(line)}`;
    else {
      open = { kind: 'text', text: unlink(line) };
      blocks.push(open);
    }
  }
  return blocks;
}

/** Splits a block into plain, `**bold**` and `` `code` `` runs (code first: no bold inside it). */
export function noteSpans(text: string): NoteSpan[] {
  const spans: NoteSpan[] = [];
  const push = (kind: NoteSpan['kind'], value: string) => {
    if (value === '') return;
    const last = spans.at(-1);
    if (last?.kind === kind) last.text += value;
    else spans.push({ kind, text: value });
  };
  text.split(/(`[^`]+`)/).forEach((part) => {
    if (/^`[^`]+`$/.test(part)) return push('code', part.slice(1, -1));
    part.split(/(\*\*.+?\*\*)/).forEach((piece) => {
      if (/^\*\*.+\*\*$/.test(piece)) push('bold', piece.slice(2, -2));
      else push('text', piece);
    });
  });
  return spans;
}

function Spans({ text }: { text: string }) {
  return noteSpans(text).map((span, index) =>
    span.kind === 'bold' ? (
      <strong key={index} className="font-semibold">
        {span.text}
      </strong>
    ) : span.kind === 'code' ? (
      <code
        key={index}
        className="rounded bg-surface-raised px-1 py-px font-mono text-[0.92em] text-fg"
      >
        {span.text}
      </code>
    ) : (
      <span key={index}>{span.text}</span>
    ),
  );
}

function ReleaseNotes({ notes }: { notes: string }) {
  return (
    <div data-testid="update-notes" className="flex flex-col gap-1 text-xs leading-relaxed text-fg">
      {noteBlocks(notes).map((block, index) =>
        block.kind === 'heading' ? (
          <div key={index} className="mt-1.5 font-medium first:mt-0">
            <Spans text={block.text} />
          </div>
        ) : block.kind === 'item' ? (
          <div key={index} className="flex gap-1.5 pl-1">
            <span aria-hidden className="text-fg-muted">
              •
            </span>
            <span>
              <Spans text={block.text} />
            </span>
          </div>
        ) : (
          <p key={index}>
            <Spans text={block.text} />
          </p>
        ),
      )}
    </div>
  );
}

const percent = (progress: number | null) =>
  progress === null ? 'Downloading…' : `Downloading… ${Math.round(progress * 100)}%`;

/** Status bar: "Update to 1.0.2" once a newer release is found; opens the dialog. */
export function UpdateStatusItem() {
  const status = useUpdates((s) => s.status);
  const openDialog = useUpdates((s) => s.openDialog);
  const update = updateOf(status);
  if (!update) return null;
  return (
    <button
      type="button"
      data-testid="status-update"
      title={`Pigeon ${update.version} is available. Click to see what's new and restart to update.`}
      onClick={openDialog}
      className="flex cursor-pointer items-center gap-1 rounded-full bg-accent px-2 py-px font-medium text-accent-fg hover:bg-accent-hover"
    >
      <ArrowDownCircle size={12} aria-hidden />
      {status.kind === 'installing' ? percent(status.progress) : `Update to ${update.version}`}
    </button>
  );
}

/** "Pigeon 1.0.2 is available": what's new, and Restart to update. */
export function UpdateDialog() {
  const status = useUpdates((s) => s.status);
  const open = useUpdates((s) => s.dialogOpen);
  const closeDialog = useUpdates((s) => s.closeDialog);
  const install = useUpdates((s) => s.install);
  const update = updateOf(status);
  const installing = status.kind === 'installing';
  return (
    <Dialog open={open && update !== undefined} onOpenChange={(next) => !next && closeDialog()}>
      <DialogContent width="md" data-testid="update-dialog">
        <DialogTitle>Pigeon {update?.version} is available</DialogTitle>
        <DialogDescription>
          You have {update?.currentVersion ?? PIGEON_VERSION}. Restarting installs the update and
          reopens Pigeon; your projects and saved changes stay as they are.
        </DialogDescription>
        {update?.notes && (
          <div className="mt-4 min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-sunken p-3">
            <div className="mb-1.5 text-xs font-medium text-fg-muted">What’s new</div>
            <ReleaseNotes notes={update.notes} />
          </div>
        )}
        {status.kind === 'error' && (
          <p role="alert" data-testid="update-error" className="mt-3 text-xs text-fail">
            {status.message}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button disabled={installing}>Later</Button>
          </DialogClose>
          <Button
            variant="primary"
            data-testid="update-restart"
            disabled={installing}
            icon={<RefreshCw aria-hidden />}
            onClick={() => void install()}
          >
            {installing ? percent(status.progress) : 'Restart to update'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Settings → About → Updates: the switch for the daily check, its status and Check now. */
export function UpdatesSetting({ id }: { id: string }) {
  const platform = usePlatform();
  const { transport } = useCapabilities();
  const enabled = useUpdates((s) => s.enabled);
  const status = useUpdates((s) => s.status);
  const check = useUpdates((s) => s.check);
  const openDialog = useUpdates((s) => s.openDialog);
  const automatic = usePreferences((s) => s.checkForUpdates);
  const setAutomatic = usePreferences((s) => s.setCheckForUpdates);

  if (!platform.updater) {
    return (
      <p data-testid="updates-unsupported" className="text-xs leading-relaxed text-fg-muted">
        {transport !== 'native'
          ? 'The web version updates itself: reload the page to get the latest.'
          : 'This version of Pigeon can’t update itself.'}
      </p>
    );
  }
  if (enabled === false) {
    return (
      <p data-testid="updates-unsupported" className="text-xs leading-relaxed text-fg-muted">
        This build can’t update itself (it wasn’t built with the update key). Download new versions
        from the release notes link below.
      </p>
    );
  }

  const update = updateOf(status);
  return (
    <div data-testid="updates-setting" className="flex flex-col gap-3">
      <label htmlFor={id} className="flex items-start justify-between gap-4">
        <span className="text-xs leading-relaxed text-fg-muted">
          <span className="block text-sm text-fg">Check automatically</span>
          Once a day, Pigeon asks GitHub whether there is a newer release. Nothing about you or your
          projects is sent.
        </span>
        <Switch
          id={id}
          data-testid="preference-check-updates"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
          className="mt-0.5"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {update ? (
          <Button size="xs" variant="primary" data-testid="updates-open" onClick={openDialog}>
            Update to {update.version}…
          </Button>
        ) : (
          <Button
            size="xs"
            data-testid="updates-check"
            disabled={status.kind === 'checking' || enabled === null}
            icon={<RefreshCw aria-hidden />}
            onClick={() => void check()}
          >
            {status.kind === 'checking' ? 'Checking…' : 'Check for updates'}
          </Button>
        )}
        <span
          data-testid="updates-status"
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={`text-xs ${status.kind === 'error' ? 'text-fail' : 'text-fg-muted'}`}
        >
          {status.kind === 'latest'
            ? `You have the latest version (${PIGEON_VERSION}).`
            : status.kind === 'available'
              ? `Pigeon ${status.update.version} is available.`
              : status.kind === 'installing'
                ? percent(status.progress)
                : status.kind === 'error'
                  ? status.message
                  : ''}
        </span>
      </div>
    </div>
  );
}
