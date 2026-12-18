import {
  FolderCog,
  GitCompareArrows,
  Info,
  Keyboard,
  Palette,
  Search,
  Send,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useId, useState } from 'react';

import { usePlatform } from '../../app/PlatformProvider';
import { cx } from '../../components/ui';
import { useAppStore } from '../../stores/AppStoreProvider';
import { AboutApp, AboutCredits, AboutLinks, CONTRIBUTORS } from './AboutSettings';
import { TextSizeControl, ThemeControl } from './AppearanceSettings';
import { CorsProxySettings } from './CorsProxySettings';
import { Diagnostics } from './Diagnostics';
import { AutoCompareControl, VolatileHeadersControl } from './ExampleSettings';
import { KeyboardSettings, shortcutCommands } from './Keyboard';
import type { SettingsScope } from './layout';
import { SettingRow, SettingsGroup } from './layout';
import { UpdatesSetting } from '../updates/UpdateUi';
import { TimeoutControl } from './RequestDefaults';
import { RunScriptsControl } from './ScriptSettings';
import { SecretsSettings } from './SecretsSettings';

interface Setting {
  id: string;
  title: string;
  description?: ReactNode;
  /** Extra words search matches (with the title and a text description). */
  keywords?: string;
  layout?: 'inline' | 'stacked';
  /** Renders the control; `id` labels it, so clicking the name reaches it. */
  control: (id: string) => ReactNode;
  /** Matches the query itself (it filters what it shows), instead of title and keywords. */
  matches?: (query: string) => boolean;
  /** The control is one field: the setting's name is its label. */
  labelled?: boolean;
  /** The control shows its own heading: no name above it. */
  bare?: boolean;
  testId?: string;
}

interface Category {
  id: string;
  title: string;
  /** Short name for the category chips. */
  chip: string;
  icon: ReactNode;
  scope: SettingsScope;
  settings: Setting[];
  testId?: string;
}

/** The category Settings shows; kept while the app runs, so Settings reopens where it was. */
let shownCategory = 'appearance';
const CATEGORY_EVENT = 'pigeon:settings-category';

/** Shows the category `id` in Settings (open or not yet open). */
export function openSettingsCategory(id: string): void {
  shownCategory = id;
  window.dispatchEvent(new CustomEvent(CATEGORY_EVENT, { detail: id }));
}

const searchText = (setting: Setting) =>
  [
    setting.title,
    typeof setting.description === 'string' ? setting.description : '',
    setting.keywords ?? '',
  ]
    .join(' ')
    .toLowerCase();

/**
 * Settings (docs/ui-ux.md §3.11): one category at a time, picked from tabs, saying who its
 * settings apply to; the search box looks through every category.
 */
export function SettingsView() {
  const platform = usePlatform();
  const project = useAppStore((s) => s.project);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(shownCategory);
  const idPrefix = useId();
  useEffect(() => {
    // Asked for a category (a command, a link): show it, not the results of an old search.
    const show = (event: Event) => {
      setActive((event as CustomEvent<string>).detail);
      setQuery('');
    };
    window.addEventListener(CATEGORY_EVENT, show);
    return () => window.removeEventListener(CATEGORY_EVENT, show);
  }, []);
  const needle = query.trim().toLowerCase();

  const projectSettings: Setting[] = project
    ? [
        {
          id: 'scripts',
          title: 'Run pre-request scripts',
          description:
            'Run the scripts saved in this project before each request is sent. They run in a sandbox without network or file access and stop after 5 seconds; variables they set become current values on this machine, never shared values.',
          keywords: 'javascript pm sandbox pre-request',
          layout: 'inline',
          control: (id) => <RunScriptsControl id={id} />,
          labelled: true,
        },
        {
          id: 'secrets',
          title: 'Secret values',
          description:
            'Values of secret-type variables and OAuth tokens stay on this machine and are never written to project files.',
          keywords: 'keychain credential password token oauth forget',
          control: () => <SecretsSettings />,
        },
        ...(platform.corsProxy
          ? [
              {
                id: 'cors-proxy',
                title: 'CORS proxy',
                description:
                  'Send this project’s requests through a proxy you run on your machine, so the browser doesn’t block them.',
                keywords: 'proxy cors browser blocked token',
                control: () => <CorsProxySettings />,
              },
            ]
          : []),
      ]
    : [];

  const categories: Category[] = [
    {
      id: 'appearance',
      title: 'Appearance',
      chip: 'Appearance',
      icon: <Palette aria-hidden />,
      scope: { kind: 'app' },
      settings: [
        {
          id: 'text-size',
          title: 'Text size',
          description: 'The size of text everywhere in Pigeon.',
          keywords: 'font size text bigger smaller larger zoom small large readable',
          control: () => <TextSizeControl />,
        },
        {
          id: 'theme',
          title: 'Theme',
          description: 'Light, dark, or the same as your system.',
          keywords: 'theme dark light mode colour color system',
          control: () => <ThemeControl />,
        },
      ],
    },
    {
      id: 'requests',
      title: 'Requests',
      chip: 'Requests',
      icon: <Send aria-hidden />,
      scope: { kind: 'app' },
      settings: [
        {
          id: 'timeout',
          title: 'Request timeout',
          description:
            'How long to wait for a response before giving up. 0 waits forever. A request’s own Settings tab can override this.',
          keywords: 'timeout wait slow default milliseconds',
          control: (id) => <TimeoutControl id={id} />,
          labelled: true,
        },
      ],
    },
    {
      id: 'responses',
      title: 'Responses & examples',
      chip: 'Responses',
      icon: <GitCompareArrows aria-hidden />,
      scope: { kind: 'app' },
      settings: [
        {
          id: 'auto-compare',
          title: 'Compare with the baseline example',
          description:
            'After each send, check the response against the request’s baseline example and show what differs.',
          keywords: 'compare diff baseline example auto',
          layout: 'inline',
          control: (id) => <AutoCompareControl id={id} />,
          labelled: true,
        },
        {
          id: 'volatile-headers',
          title: 'Headers left out of saved examples',
          description:
            'When you save a response as an example, these headers are not saved: they change on every call (dates, cookies, request ids), so they would only add noise to diffs.',
          keywords: 'headers volatile example save date cookie etag',
          control: (id) => <VolatileHeadersControl id={id} />,
          labelled: true,
        },
      ],
    },
    ...(project
      ? [
          {
            id: 'project',
            title: 'This project',
            chip: 'Project',
            icon: <FolderCog aria-hidden />,
            scope: { kind: 'project', name: project.session.name } as const,
            settings: projectSettings,
          },
        ]
      : []),
    {
      id: 'keyboard',
      title: 'Keyboard shortcuts',
      chip: 'Keyboard',
      icon: <Keyboard aria-hidden />,
      scope: { kind: 'info' },
      settings: [
        {
          id: 'shortcuts',
          title: 'Shortcuts',
          description: 'The keys for each command on this computer.',
          matches: (q) =>
            'keyboard shortcuts keys hotkeys'.includes(q) || shortcutCommands(q).length > 0,
          control: () => <KeyboardSettings query={query} />,
        },
      ],
    },
    {
      id: 'about',
      title: 'About',
      chip: 'About',
      icon: <Info aria-hidden />,
      scope: { kind: 'app' },
      testId: 'settings-group-about',
      settings: [
        {
          id: 'about-app',
          title: 'Pigeon',
          keywords: 'about version release copy',
          bare: true,
          control: () => <AboutApp />,
        },
        {
          id: 'updates',
          title: 'Updates',
          keywords: 'update upgrade new version release restart automatic check',
          control: (id) => <UpdatesSetting id={id} />,
        },
        {
          id: 'links',
          title: 'Links',
          keywords:
            'github source code repository issues bug feature release notes changelog license',
          control: () => <AboutLinks />,
        },
        {
          id: 'credits',
          title: 'Credits',
          keywords: [
            'credits thanks contributors author maintainer open source license',
            ...CONTRIBUTORS.flatMap((person) => [person.name, person.login]),
          ].join(' '),
          control: () => <AboutCredits />,
        },
        {
          id: 'diagnostics',
          title: 'Details for bug reports',
          description: 'What this build runs on and what it can do on this computer.',
          keywords: 'about diagnostics platform os capabilities secrets',
          control: () => <Diagnostics />,
        },
      ],
    },
  ];

  const shown = categories.find((category) => category.id === active) ?? categories[0]!;
  const visible = (needle === '' ? [shown] : categories)
    .map((category) => ({
      ...category,
      settings:
        needle === ''
          ? category.settings
          : category.settings.filter((setting) =>
              setting.matches
                ? setting.matches(needle)
                : `${category.title.toLowerCase()} ${searchText(setting)}`.includes(needle),
            ),
    }))
    .filter((category) => category.settings.length > 0);

  return (
    <div data-testid="settings-view" className="min-h-0 flex-1 overflow-y-auto pb-6">
      <div
        data-settings-header
        className="sticky top-0 z-10 border-b border-border/60 bg-surface px-3 pt-1 pb-2.5"
      >
        <div className="relative">
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-muted"
          />
          <input
            type="search"
            aria-label="Search settings"
            data-testid="settings-search"
            placeholder="Search settings"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
            className="h-8 w-full rounded-md border border-border bg-bg pr-8 pl-8 text-sm text-fg placeholder:text-fg-muted focus:border-accent focus:ring-3 focus:ring-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-fg-muted hover:bg-hover hover:text-fg"
            >
              <X size={12} aria-hidden />
            </button>
          )}
        </div>
        {needle === '' && (
          <div
            role="tablist"
            aria-label="Settings categories"
            className="mt-2 flex flex-wrap gap-1"
          >
            {categories.map((category) => {
              const selected = category.id === shown.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  data-testid="settings-chip"
                  data-category={category.id}
                  aria-selected={selected}
                  onClick={() => openSettingsCategory(category.id)}
                  className={cx(
                    'h-7 cursor-default rounded-full border px-3 text-xs transition-colors',
                    selected
                      ? 'border-accent bg-selected font-medium text-fg'
                      : 'border-border text-fg-muted hover:bg-hover hover:text-fg',
                  )}
                >
                  {category.chip}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {visible.length === 0 ? (
        <p data-testid="settings-no-match" className="px-4 pt-6 text-center text-sm text-fg-muted">
          No settings match “{query.trim()}”.
        </p>
      ) : (
        visible.map((category) => (
          <SettingsGroup
            key={category.id}
            id={category.id}
            icon={category.icon}
            title={category.title}
            scope={category.scope}
            testId={category.testId}
          >
            {category.settings.map((setting) => {
              const controlId = `${idPrefix}-${setting.id}`;
              if (setting.bare) {
                return (
                  <div
                    key={setting.id}
                    data-testid={`settings-row-${setting.id}`}
                    className="px-3 py-3"
                  >
                    {setting.control(controlId)}
                  </div>
                );
              }
              return (
                <SettingRow
                  key={setting.id}
                  title={setting.title}
                  description={setting.description}
                  layout={setting.layout}
                  htmlFor={setting.labelled ? controlId : undefined}
                  testId={setting.testId ?? `settings-row-${setting.id}`}
                  control={setting.control(controlId)}
                />
              );
            })}
          </SettingsGroup>
        ))
      )}
    </div>
  );
}
