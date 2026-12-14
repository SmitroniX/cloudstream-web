import { useCallback, useEffect, useMemo, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FilePlus,
  Link2,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import * as api from '../api/tauri';
import { ProxiedImage } from '../components/ProxiedImage';
import { useApp } from '../context/AppContext';
import type {
  InstalledPlugin,
  RepoPreview,
  RepositoryConfig,
  SitePlugin,
  SuggestedRepo,
} from '../types/cloudstream';
import { extractErrorMessage, formatBytes } from '../utils/format';

const MIRAHEZE_WIKI_URL = 'https://cloudstream.miraheze.org/wiki/List_of_extensions';

export function ExtensionsPage() {
  const {
    runtimeStatus,
    refreshRuntimeAndProviders,
    pendingRepoPreviewUrl,
    setPendingRepoPreviewUrl,
    notify,
  } = useApp();

  const [repos, setRepos] = useState<RepositoryConfig[]>([]);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [repoPlugins, setRepoPlugins] = useState<SitePlugin[]>([]);
  const [suggestedRepos, setSuggestedRepos] = useState<SuggestedRepo[]>([]);
  const [loadingSuggested, setLoadingSuggested] = useState(false);
  const [updates, setUpdates] = useState<SitePlugin[]>([]);
  const [logs, setLogs] = useState<string[]>([]);

  const [repoUrlInput, setRepoUrlInput] = useState('');
  const [addingRepo, setAddingRepo] = useState(false);
  const [loadingRepos, setLoadingRepos] = useState(true);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [busyPluginId, setBusyPluginId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [restartingRuntime, setRestartingRuntime] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  // Repo Preview Modal state
  const [previewTargetUrl, setPreviewTargetUrl] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<RepoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAdding, setPreviewAdding] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [langFilter, setLangFilter] = useState('All');
  const [tvTypeFilter, setTvTypeFilter] = useState('All');

  const fetchAllReposPlugins = useCallback(async (repoList: RepositoryConfig[]) => {
    const enabledRepos = repoList.filter((r) => r.enabled);
    const settled = await Promise.allSettled(
      enabledRepos.map((r) => api.fetchRepoPlugins(r.url)),
    );
    const combined: SitePlugin[] = [];
    for (const res of settled) {
      if (res.status === 'fulfilled') {
        combined.push(...res.value);
      }
    }
    setRepoPlugins(combined);
  }, []);

  const loadData = useCallback(async () => {
    setLoadingRepos(true);
    try {
      const [repoList, installedList] = await Promise.all([
        api.listRepos(),
        api.listInstalledPlugins(),
      ]);
      setRepos(repoList);
      setInstalled(installedList);
      await fetchAllReposPlugins(repoList);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setLoadingRepos(false);
    }
  }, [fetchAllReposPlugins, notify]);

  const loadSuggested = useCallback(async () => {
    setLoadingSuggested(true);
    try {
      const list = await api.fetchSuggestedRepos();
      setSuggestedRepos(list);
    } catch {
      // fallback handled in api
    } finally {
      setLoadingSuggested(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const lines = await api.getRuntimeLogs();
      setLogs(lines);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadData();
    loadSuggested();
    loadLogs();
  }, [loadData, loadLogs, loadSuggested]);

  const openPreviewModal = useCallback(async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    setPreviewTargetUrl(trimmed);
    setPreviewData(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const res = await api.previewRepo(trimmed);
      setPreviewData(res);
    } catch (err) {
      setPreviewError(extractErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  // Open Repo Preview Modal automatically if a deep-link arrived
  useEffect(() => {
    if (pendingRepoPreviewUrl) {
      const target = pendingRepoPreviewUrl;
      setPendingRepoPreviewUrl(null);
      openPreviewModal(target);
    }
  }, [openPreviewModal, pendingRepoPreviewUrl, setPendingRepoPreviewUrl]);

  const closePreviewModal = () => {
    setPreviewTargetUrl(null);
    setPreviewData(null);
    setPreviewError(null);
  };

  const handleConfirmPreviewAdd = async () => {
    if (!previewData) return;
    setPreviewAdding(true);
    try {
      const added = await api.addRepo(previewData.repo.url);
      notify(`Added repository: ${added.name}`, 'success');
      setPreviewData({ ...previewData, alreadyInstalled: true });
      await loadData();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setPreviewAdding(false);
    }
  };

  const handleRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = repoUrlInput.trim();
    if (!raw) return;

    // Intercept cloudstreamrepo:// / cs3repo:// deep links into the preview modal
    if (raw.startsWith('cloudstreamrepo://') || raw.startsWith('cs3repo://')) {
      setRepoUrlInput('');
      await openPreviewModal(raw);
      return;
    }

    setAddingRepo(true);
    try {
      const added = await api.addRepo(raw);
      setRepoUrlInput('');
      notify(`Added repository: ${added.name}`, 'success');
      await loadData();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setAddingRepo(false);
    }
  };

  const handleRemoveRepo = async (repo: RepositoryConfig) => {
    try {
      await api.removeRepo(repo.id);
      notify(`Removed ${repo.name}`, 'info');
      await loadData();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const handleRefreshRepos = async () => {
    setRefreshingAll(true);
    try {
      await fetchAllReposPlugins(repos);
      notify('Repositories refreshed', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleImportLocal = async () => {
    if (!api.isTauriEnv()) {
      notify('Local file picker is available inside the Tauri desktop app.', 'info');
      return;
    }
    try {
      const selected = await open({
        multiple: false,
        title: 'Import CloudStream Extension (.cs3)',
        filters: [{ name: 'CloudStream Extension', extensions: ['cs3', 'jar'] }],
      });
      if (!selected || Array.isArray(selected)) return;
      setBusyPluginId('local-import');
      const plugin = await api.importLocalCs3(selected);
      notify(`Imported ${plugin.name}`, 'success');
      await Promise.all([loadData(), refreshRuntimeAndProviders(), loadLogs()]);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyPluginId(null);
    }
  };

  const handleInstallOrUpdate = async (plugin: SitePlugin) => {
    setBusyPluginId(plugin.internalName);
    try {
      const installedPlugin = await api.installPlugin(plugin);
      notify(`Installed ${installedPlugin.name} (v${installedPlugin.version})`, 'success');
      setUpdates((prev) =>
        prev.filter((u) => u.internalName !== plugin.internalName),
      );
      await Promise.all([loadData(), refreshRuntimeAndProviders(), loadLogs()]);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyPluginId(null);
    }
  };

  const handleTogglePlugin = async (plugin: InstalledPlugin) => {
    setBusyPluginId(plugin.internalName);
    try {
      await api.togglePlugin(plugin.internalName, !plugin.enabled);
      await Promise.all([loadData(), refreshRuntimeAndProviders(), loadLogs()]);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyPluginId(null);
    }
  };

  const handleUninstallPlugin = async (plugin: InstalledPlugin) => {
    setBusyPluginId(plugin.internalName);
    try {
      await api.uninstallPlugin(plugin.internalName);
      notify(`Uninstalled ${plugin.name}`, 'info');
      await Promise.all([loadData(), refreshRuntimeAndProviders(), loadLogs()]);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyPluginId(null);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const found = await api.checkPluginUpdates();
      setUpdates(found);
      notify(
        found.length > 0
          ? `${found.length} plugin update(s) available`
          : 'All installed plugins are up to date',
        found.length > 0 ? 'info' : 'success',
      );
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleRestartRuntime = async () => {
    setRestartingRuntime(true);
    try {
      await api.restartRuntime();
      await Promise.all([refreshRuntimeAndProviders(), loadLogs()]);
      notify('JVM .cs3 runtime restarted', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setRestartingRuntime(false);
    }
  };

  const installedRepoUrls = useMemo(() => {
    const set = new Set<string>();
    for (const r of repos) {
      set.add(api.normalizeRepoUrl(r.url).toLowerCase());
    }
    return set;
  }, [repos]);

  const installedByInternalName = useMemo(() => {
    const map = new Map<string, InstalledPlugin>();
    for (const p of installed) {
      map.set(p.internalName, p);
    }
    return map;
  }, [installed]);

  const updatesMap = useMemo(() => {
    const map = new Map<string, SitePlugin>();
    for (const u of updates) {
      map.set(u.internalName, u);
    }
    return map;
  }, [updates]);

  const availableLanguages = useMemo(() => {
    const langs = new Set<string>();
    for (const p of repoPlugins) {
      if (p.language) langs.add(p.language.toUpperCase());
    }
    return ['All', ...Array.from(langs).sort()];
  }, [repoPlugins]);

  const availableTvTypes = useMemo(() => {
    const types = new Set<string>();
    for (const p of repoPlugins) {
      for (const t of p.tvTypes) types.add(t);
    }
    return ['All', ...Array.from(types).sort()];
  }, [repoPlugins]);

  const filteredRepoPlugins = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return repoPlugins.filter((p) => {
      if (q) {
        const match =
          p.name.toLowerCase().includes(q) ||
          p.internalName.toLowerCase().includes(q) ||
          (p.description ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (
        langFilter !== 'All' &&
        (p.language ?? '').toUpperCase() !== langFilter
      ) {
        return false;
      }
      if (tvTypeFilter !== 'All' && !p.tvTypes.includes(tvTypeFilter)) {
        return false;
      }
      return true;
    });
  }, [repoPlugins, searchTerm, langFilter, tvTypeFilter]);

  return (
    <div className="h-full overflow-y-auto px-6 py-5 space-y-7">
      {/* Header & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Extensions & Repositories</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Manage CloudStream repositories (<code className="text-[var(--accent-brand)]">cloudstreamrepo://</code>),{' '}
            <code className="text-[var(--accent-brand)]">.cs3</code> plugins, and the JVM runtime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyPluginId === 'local-import'}
            onClick={handleImportLocal}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
          >
            {busyPluginId === 'local-import' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FilePlus className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
            )}
            Import Local .cs3
          </button>
          <button
            type="button"
            disabled={checkingUpdates || installed.length === 0}
            onClick={handleCheckUpdates}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
          >
            {checkingUpdates ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Check Updates
          </button>
        </div>
      </div>

      {/* Collapsible JVM .cs3 Runtime Diagnostics Drawer */}
      <section className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)]">
        <button
          type="button"
          onClick={() => {
            const next = !diagnosticsOpen;
            setDiagnosticsOpen(next);
            if (next) loadLogs();
          }}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                runtimeStatus?.running
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]'
              }`}
            >
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                JVM .cs3 Runtime Diagnostics
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    runtimeStatus?.running
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]'
                  }`}
                >
                  {runtimeStatus?.running ? 'Running' : 'Offline'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Java {runtimeStatus?.javaVersion ?? 'Unknown'} ·{' '}
                {runtimeStatus?.loadedPlugins ?? 0} loaded plugins ·{' '}
                {runtimeStatus?.providerCount ?? 0} active providers
              </p>
            </div>
          </div>
          {diagnosticsOpen ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-secondary)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />
          )}
        </button>

        {diagnosticsOpen && (
          <div className="space-y-4 border-t border-white/[0.06] bg-[var(--bg-stage)] p-5">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3">
                <p className="text-[var(--text-muted)]">Java Version</p>
                <p className="mt-1 truncate font-mono text-white">
                  {runtimeStatus?.javaVersion ?? 'Not detected'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3">
                <p className="text-[var(--text-muted)]">Java Executable</p>
                <p
                  title={runtimeStatus?.javaPath ?? ''}
                  className="mt-1 truncate font-mono text-white"
                >
                  {runtimeStatus?.javaPath ?? 'Auto-discover'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3">
                <p className="text-[var(--text-muted)]">Loaded Plugins</p>
                <p className="mt-1 font-mono text-white">
                  {runtimeStatus?.loadedPlugins ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3">
                <p className="text-[var(--text-muted)]">Providers Registered</p>
                <p className="mt-1 font-mono text-white">
                  {runtimeStatus?.providerCount ?? 0}
                </p>
              </div>
            </div>

            {runtimeStatus?.lastError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{runtimeStatus.lastError}</span>
              </div>
            )}

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                <Terminal className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                Live Sidecar stderr Logs
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadLogs}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-3 py-1.5 text-xs text-white hover:bg-[var(--bg-control-hover)]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh Logs
                </button>
                <button
                  type="button"
                  disabled={restartingRuntime}
                  onClick={handleRestartRuntime}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-3.5 py-1.5 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
                >
                  {restartingRuntime ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3 w-3" />
                  )}
                  Restart Runtime
                </button>
              </div>
            </div>

            <pre className="max-h-52 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#0D1014] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {logs.length > 0
                ? logs.join('\n')
                : 'No stderr log entries captured yet.'}
            </pre>
          </div>
        )}
      </section>

      {/* Add & Installed Repositories */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">
            Your Repositories ({repos.length})
          </h2>
          {repos.length > 0 && (
            <button
              type="button"
              disabled={refreshingAll}
              onClick={handleRefreshRepos}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-brand)] hover:text-[var(--accent-brand-hover)]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingAll ? 'animate-spin' : ''}`}
              />
              Refresh All
            </button>
          )}
        </div>

        <form onSubmit={handleRepoSubmit} className="flex flex-wrap gap-2.5">
          <input
            type="text"
            value={repoUrlInput}
            onChange={(e) => setRepoUrlInput(e.target.value)}
            placeholder="Paste cloudstreamrepo://... or https://.../repo.json"
            className="h-10 min-w-[260px] flex-1 rounded-full bg-[var(--bg-control)] px-4 text-sm text-white placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-control-hover)] focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <button
            type="button"
            disabled={!repoUrlInput.trim()}
            onClick={() => openPreviewModal(repoUrlInput)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
          >
            <Eye className="h-3.5 w-3.5" />
            Preview
          </button>
          <button
            type="submit"
            disabled={addingRepo || !repoUrlInput.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-5 text-xs font-semibold text-[#14171C] transition-colors hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
          >
            {addingRepo ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Add Repo
          </button>
        </form>

        {repos.length > 0 && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {repos.map((repo) => (
              <div
                key={repo.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {repo.iconUrl && (
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={repo.iconUrl}
                        alt={repo.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {repo.name}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {repo.url}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openPreviewModal(repo.url)}
                    title="Inspect repository"
                    className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRepo(repo)}
                    title="Remove Repository"
                    className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Suggested Repositories (Official Directory) */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[var(--accent-brand)]" />
            <h2 className="text-base font-bold text-white">
              Suggested Repositories (Official Directory)
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={MIRAHEZE_WIKI_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
              Open Miraheze Wiki
            </a>
            <button
              type="button"
              disabled={loadingSuggested}
              onClick={loadSuggested}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingSuggested ? 'animate-spin' : ''}`}
              />
              Refresh Directory
            </button>
          </div>
        </div>

        {loadingSuggested && suggestedRepos.length === 0 ? (
          <div className="flex items-center gap-2 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brand)]" />
            Fetching official CloudStream repository directory...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {suggestedRepos.map((s) => {
              const normalized = api.normalizeRepoUrl(s.rawUrl || s.url).toLowerCase();
              const isAdded = installedRepoUrls.has(normalized);
              return (
                <div
                  key={s.url}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-4 transition-colors hover:border-white/15"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-white">
                          {s.name}
                        </h3>
                        {s.language && (
                          <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                            {s.language}
                          </span>
                        )}
                        {isAdded && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Added
                          </span>
                        )}
                      </div>
                      {s.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                          {s.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openPreviewModal(s.url)}
                      title={`Preview ${s.url}`}
                      className="inline-flex min-w-0 flex-1 items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-3 py-1.5 text-left text-[11px] font-mono text-[var(--accent-brand)] transition-colors hover:bg-[var(--bg-control-hover)]"
                    >
                      <Link2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">{s.url}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openPreviewModal(s.url)}
                      className="shrink-0 rounded-full bg-[var(--pill-active-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
                    >
                      {isAdded ? 'Inspect' : 'Preview & Add'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Installed Plugins */}
      <section className="space-y-3.5">
        <h2 className="text-base font-bold text-white">
          Installed Extensions ({installed.length})
        </h2>
        {installed.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[var(--bg-sidebar)]/60 p-6 text-center text-xs text-[var(--text-secondary)]">
            No plugins installed yet. Preview a repository above or import a local{' '}
            <code className="text-[var(--accent-brand)]">.cs3</code> file.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {installed.map((plugin) => {
              const updateCandidate = updatesMap.get(plugin.internalName);
              const busy = busyPluginId === plugin.internalName;

              return (
                <div
                  key={plugin.internalName}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={plugin.iconUrl}
                        alt={plugin.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-white">
                          {plugin.name}
                        </p>
                        <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          v{plugin.version}
                        </span>
                        {plugin.language && (
                          <span className="rounded-full bg-[var(--accent-brand-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--accent-brand)]">
                            {plugin.language}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                        {plugin.description || plugin.tvTypes.join(', ') || plugin.internalName}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {updateCandidate && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleInstallOrUpdate(updateCandidate)}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400"
                      >
                        <Download className="h-3.5 w-3.5" />
                        v{updateCandidate.version}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTogglePlugin(plugin)}
                      title={plugin.enabled ? 'Disable' : 'Enable'}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        plugin.enabled
                          ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-white'
                      }`}
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Power className="h-3.5 w-3.5" />
                      )}
                      {plugin.enabled ? 'Enabled' : 'Disabled'}
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUninstallPlugin(plugin)}
                      title="Uninstall"
                      className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Browse Available Repo Plugins */}
      <section className="space-y-3.5 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">
            Available Plugins ({filteredRepoPlugins.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter plugins..."
                className="h-9 rounded-full bg-[var(--bg-control)] pl-8 pr-3.5 text-xs text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
              />
            </div>

            <select
              aria-label="Filter by language"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="h-9 rounded-full bg-[var(--bg-control)] px-3.5 text-xs text-white focus:outline-none"
            >
              {availableLanguages.map((l) => (
                <option key={l} value={l} className="bg-[#181C22]">
                  Lang: {l}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by media type"
              value={tvTypeFilter}
              onChange={(e) => setTvTypeFilter(e.target.value)}
              className="h-9 rounded-full bg-[var(--bg-control)] px-3.5 text-xs text-white focus:outline-none"
            >
              {availableTvTypes.map((t) => (
                <option key={t} value={t} className="bg-[#181C22]">
                  Type: {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingRepos ? (
          <div className="flex items-center justify-center py-12 text-[var(--text-secondary)]">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[var(--accent-brand)]" />
            <span className="text-xs">Loading repository catalogs...</span>
          </div>
        ) : filteredRepoPlugins.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-6 text-center text-xs text-[var(--text-secondary)]">
            No plugins match your current filters.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {filteredRepoPlugins.map((plugin) => {
              const existing = installedByInternalName.get(plugin.internalName);
              const isOutdated = existing && plugin.version > existing.version;
              const busy = busyPluginId === plugin.internalName;

              return (
                <div
                  key={`${plugin.repoUrl}-${plugin.internalName}`}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3.5 transition-colors hover:border-white/15"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={plugin.iconUrl}
                        alt={plugin.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-white">
                          {plugin.name}
                        </p>
                        <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          v{plugin.version}
                        </span>
                        {plugin.language && (
                          <span className="rounded-full bg-[var(--accent-brand-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--accent-brand)]">
                            {plugin.language}
                          </span>
                        )}
                        {plugin.fileSize ? (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {formatBytes(plugin.fileSize)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                        {plugin.description || plugin.tvTypes.join(' · ')}
                      </p>
                    </div>
                  </div>

                  {existing && !isOutdated ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Installed
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleInstallOrUpdate(plugin)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-4 py-1.5 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {isOutdated ? 'Update' : 'Install'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Repo Preview & Install Modal */}
      {previewTargetUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-white">
                  Repository Preview
                </h2>
                <p className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                  {previewTargetUrl}
                </p>
              </div>
              <button
                type="button"
                onClick={closePreviewModal}
                className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {previewLoading ? (
                <div className="flex flex-col items-center justify-center py-14 text-[var(--text-secondary)]">
                  <Loader2 className="mb-3 h-7 w-7 animate-spin text-[var(--accent-brand)]" />
                  <p className="text-sm">Fetching repository manifest & plugin list...</p>
                </div>
              ) : previewError ? (
                <div className="rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">
                  <p className="font-semibold">Unable to preview repository</p>
                  <p className="mt-1 text-xs text-red-300/80">{previewError}</p>
                </div>
              ) : previewData ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-[var(--bg-stage)] p-4">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-[var(--bg-control)]">
                        <ProxiedImage
                          src={previewData.repo.iconUrl}
                          alt={previewData.repo.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-base font-bold text-white">
                            {previewData.repo.name}
                          </h3>
                          {previewData.alreadyInstalled && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              Installed
                            </span>
                          )}
                        </div>
                        {previewData.repo.description && (
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {previewData.repo.description}
                          </p>
                        )}
                        <p className="mt-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {previewData.repo.url}
                        </p>
                      </div>
                    </div>

                    {!previewData.alreadyInstalled && (
                      <button
                        type="button"
                        disabled={previewAdding}
                        onClick={handleConfirmPreviewAdd}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-5 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
                      >
                        {previewAdding ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Add Repository
                      </button>
                    )}
                  </div>

                  <div>
                    <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Included Extensions ({previewData.plugins.length})
                    </p>
                    <div className="space-y-2">
                      {previewData.plugins.map((pl) => {
                        const existing = installedByInternalName.get(pl.internalName);
                        const busy = busyPluginId === pl.internalName;
                        return (
                          <div
                            key={`${pl.internalName}-${pl.url}`}
                            className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-stage)] px-3.5 py-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-control)]">
                                <ProxiedImage
                                  src={pl.iconUrl}
                                  alt={pl.name}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="truncate text-xs font-semibold text-white">
                                    {pl.name}
                                  </p>
                                  <span className="text-[10px] text-[var(--text-muted)]">
                                    v{pl.version}
                                  </span>
                                  {pl.language && (
                                    <span className="rounded-full bg-[var(--accent-brand-soft)] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-[var(--accent-brand)]">
                                      {pl.language}
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-[11px] text-[var(--text-secondary)]">
                                  {pl.description || pl.tvTypes.join(' · ')}
                                </p>
                              </div>
                            </div>

                            {existing && existing.version >= pl.version ? (
                              <span className="shrink-0 text-[11px] font-medium text-emerald-400">
                                Installed
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleInstallOrUpdate(pl)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--bg-control)] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
                              >
                                {busy ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Download className="h-3 w-3" />
                                )}
                                Install
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
