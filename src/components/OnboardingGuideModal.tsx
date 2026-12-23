import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Puzzle,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import * as api from '../api/tauri';
import { ProxiedImage } from './ProxiedImage';
import { useApp } from '../context/AppContext';
import type { DnsProvider, SitePlugin, ThemeName } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

export const GUIDE_REPLAY_EVENT = 'cs-open-onboarding-guide';
const ONBOARDING_DONE_KEY = 'cs_onboarding_done';

const TOTAL_STEPS = 3;

const THEME_OPTIONS: Array<{ id: ThemeName; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const DNS_OPTIONS: Array<{ id: DnsProvider; label: string; hint: string }> = [
  { id: 'system', label: 'System DNS', hint: 'Default OS network resolver' },
  {
    id: 'cloudflare',
    label: 'Cloudflare 1.1.1.1',
    hint: 'Encrypted DoH — helps bypass ISP domain blocks',
  },
  {
    id: 'adguard',
    label: 'AdGuard DNS',
    hint: 'Encrypted DoH with ad and tracker filtering',
  },
];

interface RepoChoice {
  name: string;
  url: string;
  isConfigured: boolean;
}

const CURATED_STARTER_REPOS: Array<{ name: string; url: string }> = [
  {
    name: 'Raghav Repo',
    url: 'https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json',
  },
  {
    name: 'Phisher Repo',
    url: 'https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/refs/heads/builds/repo.json',
  },
  {
    name: 'CSX / Megix',
    url: 'https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds/CS.json',
  },
];

type PluginCategoryId =
  | 'all'
  | 'movies'
  | 'tv'
  | 'anime'
  | 'asian_drama'
  | 'cartoons'
  | 'live_others';

const CATEGORY_DEFS: Array<{ id: PluginCategoryId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'TV Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'asian_drama', label: 'Asian Drama' },
  { id: 'cartoons', label: 'Cartoons' },
  { id: 'live_others', label: 'Live / Others' },
];

function classifyPluginCategories(plugin: SitePlugin): Set<PluginCategoryId> {
  const cats = new Set<PluginCategoryId>();
  const types = (plugin.tvTypes ?? []).map((t) =>
    t.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );
  for (const t of types) {
    if (t.includes('movie') && !t.includes('anime')) cats.add('movies');
    else if (t === 'torrent') cats.add('movies');
    if (
      t.includes('tvseries') ||
      t === 'tv' ||
      t.includes('series') ||
      t.includes('show') ||
      t.includes('documentary')
    ) {
      cats.add('tv');
    }
    if (t.includes('anime') || t === 'ova' || t.includes('manga')) {
      cats.add('anime');
    }
    if (
      t.includes('asiandrama') ||
      t.includes('kdrama') ||
      t.includes('cdrama') ||
      t === 'drama'
    ) {
      cats.add('asian_drama');
    }
    if (t.includes('cartoon') || t.includes('animation')) {
      cats.add('cartoons');
    }
    if (
      t.includes('live') ||
      t.includes('iptv') ||
      t.includes('podcast') ||
      t.includes('audio') ||
      t.includes('nsfw') ||
      t.includes('other')
    ) {
      cats.add('live_others');
    }
  }
  if (cats.size === 0) {
    cats.add('live_others');
  }
  return cats;
}

function normalizedUrlKey(raw: string): string {
  return api.normalizeRepoUrl(raw).trim().toLowerCase();
}

export function OnboardingGuideModal() {
  const {
    settings,
    settingsLoaded,
    updateSettings,
    setThemeMode,
    setActiveTab,
    refreshRuntimeAndProviders,
    notify,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [isReplay, setIsReplay] = useState(false);
  const [step, setStep] = useState(0);
  const [busyDns, setBusyDns] = useState(false);

  // Plugin browser state
  const [repoChoices, setRepoChoices] = useState<RepoChoice[]>(() =>
    CURATED_STARTER_REPOS.map((r) => ({ ...r, isConfigured: false })),
  );
  const [configuredRepoKeys, setConfiguredRepoKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedRepoUrl, setSelectedRepoUrl] = useState<string>(
    CURATED_STARTER_REPOS[0].url,
  );
  const [plugins, setPlugins] = useState<SitePlugin[]>([]);
  const [loadingPlugins, setLoadingPlugins] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] =
    useState<PluginCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [installedNames, setInstalledNames] = useState<Set<string>>(
    () => new Set(),
  );
  const [installingKey, setInstallingKey] = useState<string | null>(null);

  const checkedOnceRef = useRef(false);
  const repoPluginsCacheRef = useRef<Map<string, SitePlugin[]>>(new Map());
  const loadSeqRef = useRef(0);

  const installedCount = installedNames.size;
  const requiresInstall = !isReplay && installedCount === 0;

  // Auto-open ONLY on true first launch with 0 installed plugins
  useEffect(() => {
    if (!settingsLoaded || checkedOnceRef.current) return;
    checkedOnceRef.current = true;

    let doneLocal = false;
    try {
      doneLocal = localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
    } catch {
      doneLocal = false;
    }

    if (settings.hasCompletedOnboarding || doneLocal) {
      try {
        localStorage.setItem(ONBOARDING_DONE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return;
    }

    let cancelled = false;
    api
      .listInstalledPlugins()
      .then((list) => {
        if (cancelled) return;
        if (list.length > 0) {
          setInstalledNames(
            new Set(list.map((p) => p.internalName.toLowerCase())),
          );
          try {
            localStorage.setItem(ONBOARDING_DONE_KEY, '1');
          } catch {
            // ignore storage errors
          }
          void updateSettings({ ...settings, hasCompletedOnboarding: true }).catch(
            () => {},
          );
          return;
        }
        setIsReplay(false);
        setStep(0);
        setOpen(true);
      })
      .catch(() => {
        if (cancelled) return;
        setIsReplay(false);
        setStep(0);
        setOpen(true);
      });

    return () => {
      cancelled = true;
    };
  }, [settingsLoaded, settings, updateSettings]);

  // Manual replay via Guide & Help -> "Run Setup"
  useEffect(() => {
    const onReplay = () => {
      setIsReplay(true);
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(GUIDE_REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(GUIDE_REPLAY_EVENT, onReplay);
  }, []);

  const fetchPluginsForRepo = useCallback(
    async (repoUrl: string, force = false) => {
      const normalized = api.normalizeRepoUrl(repoUrl);
      if (!normalized) return;

      const cacheKey = normalized.toLowerCase();
      if (!force) {
        const cached = repoPluginsCacheRef.current.get(cacheKey);
        if (cached) {
          setPlugins(cached);
          setRepoError(null);
          setLoadingPlugins(false);
          return;
        }
      }

      const seq = ++loadSeqRef.current;
      setLoadingPlugins(true);
      setRepoError(null);
      try {
        const raw = await api.fetchRepoPlugins(normalized);
        if (loadSeqRef.current !== seq) return;
        // Hide explicitly disabled/broken (status === 0) plugins and prioritize working (status === 1)
        const visible = raw
          .filter((p) => p.status !== 0)
          .sort((a, b) => {
            const rankA = a.status === 1 ? 0 : 1;
            const rankB = b.status === 1 ? 0 : 1;
            if (rankA !== rankB) return rankA - rankB;
            return a.name.localeCompare(b.name);
          });
        repoPluginsCacheRef.current.set(cacheKey, visible);
        setPlugins(visible);
      } catch (err) {
        if (loadSeqRef.current !== seq) return;
        setPlugins([]);
        setRepoError(extractErrorMessage(err));
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingPlugins(false);
        }
      }
    },
    [],
  );

  // Pre-fetch configured repos, installed plugins, and initial repo plugins as soon as modal opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    (async () => {
      const [reposRes, installedRes] = await Promise.allSettled([
        api.listRepos(),
        api.listInstalledPlugins(),
      ]);
      if (cancelled) return;

      if (installedRes.status === 'fulfilled') {
        setInstalledNames(
          new Set(installedRes.value.map((p) => p.internalName.toLowerCase())),
        );
      }

      const merged: RepoChoice[] = [];
      const seen = new Set<string>();
      const configuredKeys = new Set<string>();

      if (reposRes.status === 'fulfilled') {
        for (const r of reposRes.value) {
          const norm = api.normalizeRepoUrl(r.url);
          const key = norm.toLowerCase();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          configuredKeys.add(key);
          merged.push({
            name: r.name || 'Repository',
            url: norm,
            isConfigured: true,
          });
        }
      }

      for (const starter of CURATED_STARTER_REPOS) {
        const norm = api.normalizeRepoUrl(starter.url);
        const key = norm.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({
          name: starter.name,
          url: norm,
          isConfigured: false,
        });
      }

      setConfiguredRepoKeys(configuredKeys);
      setRepoChoices(merged);

      const initialUrl = merged[0]?.url ?? CURATED_STARTER_REPOS[0].url;
      setSelectedRepoUrl((prev) =>
        prev && merged.some((c) => c.url === prev) ? prev : initialUrl,
      );
      void fetchPluginsForRepo(initialUrl, false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, fetchPluginsForRepo]);

  const handleSelectRepo = (url: string) => {
    if (url === selectedRepoUrl && plugins.length > 0 && !repoError) return;
    setSelectedRepoUrl(url);
    setSelectedCategory('all');
    setSearchQuery('');
    void fetchPluginsForRepo(url, false);
  };

  const handleInstallPlugin = async (plugin: SitePlugin) => {
    const pluginKey = plugin.internalName.toLowerCase();
    if (installingKey || installedNames.has(pluginKey)) return;

    setInstallingKey(pluginKey);
    try {
      const repoNorm = api.normalizeRepoUrl(plugin.repoUrl || selectedRepoUrl);
      const repoKey = normalizedUrlKey(repoNorm);
      if (repoNorm && !configuredRepoKeys.has(repoKey)) {
        try {
          await api.addRepo(repoNorm);
          setConfiguredRepoKeys((prev) => {
            const next = new Set(prev);
            next.add(repoKey);
            return next;
          });
          setRepoChoices((prev) =>
            prev.map((c) =>
              normalizedUrlKey(c.url) === repoKey
                ? { ...c, isConfigured: true }
                : c,
            ),
          );
        } catch {
          // Non-fatal: still proceed to install the plugin directly
        }
      }

      await api.installPlugin(plugin);
      setInstalledNames((prev) => {
        const next = new Set(prev);
        next.add(pluginKey);
        return next;
      });
      notify(`Installed ${plugin.name}`, 'success');
      void refreshRuntimeAndProviders();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setInstallingKey(null);
    }
  };

  const finishSetup = useCallback(
    async (goHome: boolean) => {
      try {
        localStorage.setItem(ONBOARDING_DONE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      setOpen(false);
      try {
        await updateSettings({ ...settings, hasCompletedOnboarding: true });
      } catch {
        // non-fatal
      }
      if (goHome) {
        void refreshRuntimeAndProviders();
        setActiveTab('home');
      }
    },
    [settings, updateSettings, refreshRuntimeAndProviders, setActiveTab],
  );

  // Block Escape bypass while first-run requires at least 1 installed plugin (unless offline error fallback)
  const canDismissWithoutInstall = !requiresInstall || Boolean(repoError);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canDismissWithoutInstall) {
        e.preventDefault();
        void finishSetup(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, canDismissWithoutInstall, finishSetup]);

  const categoryCounts = useMemo(() => {
    const counts: Record<PluginCategoryId, number> = {
      all: plugins.length,
      movies: 0,
      tv: 0,
      anime: 0,
      asian_drama: 0,
      cartoons: 0,
      live_others: 0,
    };
    for (const p of plugins) {
      const cats = classifyPluginCategories(p);
      cats.forEach((c) => {
        counts[c] += 1;
      });
    }
    return counts;
  }, [plugins]);

  const filteredPlugins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plugins.filter((p) => {
      if (selectedCategory !== 'all') {
        const cats = classifyPluginCategories(p);
        if (!cats.has(selectedCategory)) return false;
      }
      if (!q) return true;
      const hay = [
        p.name,
        p.internalName,
        p.description ?? '',
        p.language ?? '',
        ...(p.tvTypes ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [plugins, selectedCategory, searchQuery]);

  if (!open) return null;

  const handleSelectDns = async (dns: DnsProvider) => {
    if (busyDns || settings.dnsProvider === dns) return;
    setBusyDns(true);
    try {
      await updateSettings({ ...settings, dnsProvider: dns });
      notify('DNS setting updated', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyDns(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick setup"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div
        className={`flex max-h-[85vh] w-full flex-col rounded-2xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl transition-[max-width] duration-200 ${
          step === 2 ? 'max-w-2xl' : 'max-w-md'
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-white">Quick Setup</h2>
            <span className="text-xs text-[var(--text-muted)]">
              {step + 1} / {TOTAL_STEPS}
            </span>
            {step === 2 && installedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                <Check className="h-3 w-3" />
                {installedCount} installed
              </span>
            )}
          </div>
          {canDismissWithoutInstall && (
            <button
              type="button"
              onClick={() => void finishSetup(false)}
              aria-label="Close setup"
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div
          className={`min-h-0 flex-1 px-5 py-4 ${
            step === 2 ? 'flex flex-col gap-3 overflow-hidden' : 'space-y-4 overflow-y-auto'
          }`}
        >
          {step === 0 && (
            <>
              <div>
                <h3 className="text-sm font-medium text-white">Choose appearance</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  System follows your OS theme automatically. You can change this anytime.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] p-1">
                {THEME_OPTIONS.map((opt) => {
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setThemeMode(opt.id)}
                      className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--pill-active-bg)] text-[var(--pill-active-text)]'
                          : 'text-[var(--text-secondary)] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <h3 className="text-sm font-medium text-white">ISP bypass &amp; DNS</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  If streaming sites are blocked by your ISP, choose encrypted DNS over HTTPS.
                </p>
              </div>
              <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-stage)]">
                {DNS_OPTIONS.map((opt) => {
                  const active = settings.dnsProvider === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busyDns}
                      onClick={() => handleSelectDns(opt.id)}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white">{opt.label}</p>
                        <p className="text-[11px] text-[var(--text-secondary)]">{opt.hint}</p>
                      </div>
                      {active && (
                        <Check className="h-4 w-4 shrink-0 text-[var(--text-primary)]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="shrink-0">
                <h3 className="text-sm font-medium text-white">
                  Install your first plugin
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Pick a repository and category below, then install at least one plugin to start streaming right away.
                </p>
              </div>

              {/* Repository Selector Strip */}
              <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto pb-0.5">
                {repoChoices.map((repo) => {
                  const active =
                    normalizedUrlKey(repo.url) === normalizedUrlKey(selectedRepoUrl);
                  return (
                    <button
                      key={repo.url}
                      type="button"
                      onClick={() => handleSelectRepo(repo.url)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[var(--accent-brand)] bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]'
                          : 'border-white/10 bg-[var(--bg-stage)] text-[var(--text-secondary)] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      {repo.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => void fetchPluginsForRepo(selectedRepoUrl, true)}
                  disabled={loadingPlugins}
                  title="Refresh plugin list"
                  className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[var(--bg-stage)] text-[var(--text-secondary)] transition-colors hover:text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingPlugins ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {/* Search + Category Pills */}
              <div className="shrink-0 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search plugins by name, language, or category..."
                    className="w-full rounded-lg border border-white/10 bg-[var(--bg-stage)] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent-brand)] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {CATEGORY_DEFS.filter(
                    (c) => c.id === 'all' || categoryCounts[c.id] > 0,
                  ).map((cat) => {
                    const active = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[var(--pill-active-bg)] text-[var(--pill-active-text)]'
                            : 'bg-[var(--bg-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
                        }`}
                      >
                        {cat.label}
                        <span className="ml-1 opacity-70">
                          {categoryCounts[cat.id]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Plugin List */}
              <div className="min-h-[220px] flex-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] p-2">
                {loadingPlugins ? (
                  <div className="space-y-2 p-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={`sk-${i}`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-[var(--bg-sidebar)] p-2.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-lg" />
                          <div className="flex-1 space-y-1.5">
                            <div className="skeleton-shimmer h-3.5 w-1/3 rounded" />
                            <div className="skeleton-shimmer h-2.5 w-2/3 rounded" />
                          </div>
                        </div>
                        <div className="skeleton-shimmer h-7 w-16 shrink-0 rounded-lg" />
                      </div>
                    ))}
                  </div>
                ) : repoError ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                    <AlertCircle className="h-7 w-7 text-amber-400" />
                    <div>
                      <p className="text-xs font-medium text-white">
                        Could not load plugins from this repository
                      </p>
                      <p className="mt-1 max-w-sm text-[11px] text-[var(--text-secondary)]">
                        {repoError}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void fetchPluginsForRepo(selectedRepoUrl, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pill-active-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--pill-active-text)]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                      {requiresInstall && (
                        <button
                          type="button"
                          onClick={() => void finishSetup(true)}
                          className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-white"
                        >
                          Continue Offline
                        </button>
                      )}
                    </div>
                  </div>
                ) : filteredPlugins.length === 0 ? (
                  <div className="flex h-full items-center justify-center p-6 text-center text-xs text-[var(--text-secondary)]">
                    No plugins match your current filter. Try another category or repository.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredPlugins.map((plugin) => {
                      const pKey = plugin.internalName.toLowerCase();
                      const isInstalled = installedNames.has(pKey);
                      const isInstalling = installingKey === pKey;
                      const badges = (plugin.tvTypes ?? []).slice(0, 2);
                      return (
                        <div
                          key={`${plugin.repoUrl}-${plugin.internalName}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-[var(--bg-sidebar)] px-3 py-2 transition-colors hover:border-white/15"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <ProxiedImage
                              src={plugin.iconUrl}
                              alt={plugin.name}
                              className="h-9 w-9 shrink-0 rounded-lg object-cover"
                              fallback={<Puzzle className="h-4 w-4 opacity-60" />}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-xs font-semibold text-white">
                                  {plugin.name}
                                </p>
                                {plugin.language && (
                                  <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                                    {plugin.language}
                                  </span>
                                )}
                                {badges.map((t) => (
                                  <span
                                    key={t}
                                    className="rounded bg-[var(--accent-brand-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-brand)]"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                              {plugin.description && (
                                <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                                  {plugin.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {isInstalled ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                              Installed
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(installingKey)}
                              onClick={() => void handleInstallPlugin(plugin)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-brand)] px-2.5 py-1.5 text-[11px] font-semibold text-[#14171C] transition-colors hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
                            >
                              {isInstalling ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Installing...
                                </>
                              ) : (
                                <>
                                  <Download className="h-3.5 w-3.5" />
                                  Install
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3.5">
          <div className="min-w-0">
            {step === 2 && requiresInstall ? (
              <p className="text-[11px] font-medium text-amber-400">
                Install at least 1 plugin to continue
              </p>
            ) : !requiresInstall ? (
              <button
                type="button"
                onClick={() => void finishSetup(false)}
                className="text-xs text-[var(--text-secondary)] hover:text-white"
              >
                Skip
              </button>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">
                Step {step + 1} of {TOTAL_STEPS}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-control)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}

            {step < TOTAL_STEPS - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--pill-active-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={requiresInstall}
                onClick={() => void finishSetup(true)}
                className="rounded-lg bg-[var(--pill-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {installedCount > 0
                  ? `Start Watching (${installedCount})`
                  : 'Start Watching'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
