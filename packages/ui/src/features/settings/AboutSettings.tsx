import { PIGEON_VERSION } from '@pigeon/core';
import type { PigeonLink } from '@pigeon/platform';
import { PIGEON_LINKS } from '@pigeon/platform';
import { Bug, Check, Code, Copy, ExternalLink, Newspaper, Scale, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';

import pigeonIcon from '../../assets/pigeon-icon.png';
import { OS_LABELS, PLATFORM_KIND_LABELS } from '../../app/platformLabels';
import { usePlatform } from '../../app/PlatformProvider';
import { Button } from '../../components/ui';
import contributorsFile from './contributors.json';

export interface Contributor {
  login: string;
  name: string;
  contributions: number;
}

/**
 * The repository's contributors, most commits first: copied from GitHub by `pnpm credits:sync`
 * before each release (scripts/sync-contributors.mjs), so About never contacts GitHub.
 */
export const CONTRIBUTORS: readonly Contributor[] = contributorsFile;

/** "Pigeon 1.0.1 · Desktop · macOS": what a bug report needs first. */
export function versionInfo(kind: keyof typeof PLATFORM_KIND_LABELS, os: keyof typeof OS_LABELS) {
  return `Pigeon ${PIGEON_VERSION} · ${PLATFORM_KIND_LABELS[kind]} · ${OS_LABELS[os]}`;
}

/** Settings → About → the app: name, version, what it is, and copying the version for a report. */
export function AboutApp() {
  const platform = usePlatform();
  const [copied, setCopied] = useState(false);
  const info = versionInfo(platform.kind, platform.os);
  return (
    <div data-testid="about-app" className="flex items-start gap-3">
      <img src={pigeonIcon} alt="" aria-hidden width={44} height={44} className="size-11" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-round text-base font-semibold text-fg">Pigeon</span>
          <span data-testid="about-version" className="font-mono text-xs text-fg-muted">
            v{PIGEON_VERSION}
          </span>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
          A lightweight, local-first API client that keeps collections as plain Postman files in
          your Git repository and catches API regressions.
        </p>
        <Button
          size="xs"
          data-testid="about-copy-version"
          className="mt-2"
          icon={copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          title={info}
          onClick={() => {
            void navigator.clipboard?.writeText(info).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => undefined,
            );
          }}
        >
          {copied ? 'Copied' : 'Copy version info'}
        </Button>
      </div>
    </div>
  );
}

/** One of Pigeon's pages: the desktop opens it in the browser, elsewhere it's a plain link. */
function PigeonPage({
  link,
  icon,
  children,
}: {
  link: PigeonLink;
  icon: ReactNode;
  children: string;
}) {
  const platform = usePlatform();
  const className =
    'flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 text-sm text-fg transition-colors hover:bg-hover [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-fg-muted';
  const content = (
    <>
      {icon}
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      <ExternalLink aria-hidden />
    </>
  );
  return platform.openLink ? (
    <button
      type="button"
      data-testid={`about-link-${link}`}
      title={PIGEON_LINKS[link]}
      onClick={() => platform.openLink?.(link)}
      className={className}
    >
      {content}
    </button>
  ) : (
    <a
      href={PIGEON_LINKS[link]}
      target="_blank"
      rel="noreferrer"
      data-testid={`about-link-${link}`}
      title={PIGEON_LINKS[link]}
      className={className}
    >
      {content}
    </a>
  );
}

/** Settings → About → links to the source, issues, release notes and license. */
export function AboutLinks() {
  return (
    <nav aria-label="Pigeon on the web" className="-mx-2 flex flex-col">
      <PigeonPage link="repository" icon={<Code aria-hidden />}>
        Source code on GitHub
      </PigeonPage>
      <PigeonPage link="issues" icon={<Bug aria-hidden />}>
        Report a bug or request a feature
      </PigeonPage>
      <PigeonPage link="releases" icon={<Newspaper aria-hidden />}>
        Release notes
      </PigeonPage>
      <PigeonPage link="license" icon={<Scale aria-hidden />}>
        Apache License 2.0
      </PigeonPage>
    </nav>
  );
}

/** Settings → About → who made Pigeon, its license, and that it isn't Postman's. */
export function AboutCredits({
  contributors = CONTRIBUTORS,
}: {
  contributors?: readonly Contributor[];
}) {
  return (
    <div data-testid="about-credits" className="text-xs leading-relaxed text-fg-muted">
      <p className="mb-1.5 font-medium text-fg">
        {contributors.length === 1 ? 'Contributor' : `Contributors (${contributors.length})`}
      </p>
      <ul data-testid="about-contributors" className="flex flex-col gap-0.5">
        {contributors.map((person) => (
          <li key={person.login} data-testid="about-contributor">
            <span className="text-fg">{person.name}</span>
            {person.name !== person.login && <> @{person.login}</>} · {person.contributions}{' '}
            {person.contributions === 1 ? 'commit' : 'commits'}
          </li>
        ))}
      </ul>
      <div className="-mx-2 mt-1">
        <PigeonPage link="contributors" icon={<Users aria-hidden />}>
          See all contributors on GitHub
        </PigeonPage>
      </div>
      <p className="mt-2">Free and open source under the Apache License 2.0: © 2026 Amaan Khan.</p>
      <p className="mt-2.5">
        Pigeon reads and writes the Postman Collection v2.1 format; it is not affiliated with or
        endorsed by Postman, Inc.
      </p>
    </div>
  );
}
