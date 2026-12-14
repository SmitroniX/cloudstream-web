import { useCallback, useEffect, useMemo, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FilePlus,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import * as api from '../api/tauri';
import { ProxiedImage } from '../components/ProxiedImage';
import { useApp } from '../context/AppContext';
import type {
  InstalledPlugin,
  RepositoryConfig,
  SitePlugin,
} from '../types/cloudstream';
import { extractErrorMessage, formatBytes } from '../utils/format';

export function ExtensionsPage() {
  const { runtimeStatus, refreshRuntimeAndProviders, notify } = useApp();

  const [repos, setRepos] = useState<RepositoryConfig[]>([]);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [repoPlugins, setRepoPlugins] = useState<SitePlugin[]>([]);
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
    loadLogs();
  }, [loadData, loadLogs]);

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = repoUrlInput.trim();
    if (!url) return;
    setAddingRepo(true);
    try {
      const added = await api.addRepo(url);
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
          <p className="mt-0.5 text-xs text-slate-400">
            Manage CloudStream repositories, `.cs3` plugins, and the JVM extension runtime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyPluginId === 'local-import'}
            onClick={handleImportLocal}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#11141D] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-blue-400/40 hover:bg-[#181C28]"
          >
            {busyPluginId === 'local-import' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FilePlus className="h-3.5 w-3.5 text-blue-400" />
            )}
            Import Local .cs3
          </button>
          <button
            type="button"
            disabled={checkingUpdates || installed.length === 0}
            onClick={handleCheckUpdates}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#11141D] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-blue-400/40 hover:bg-[#181C28] disabled:opacity-50"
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
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141D]">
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
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                runtimeStatus?.running
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              <Cpu className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                JVM .cs3 Runtime Diagnostics
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    runtimeStatus?.running
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {runtimeStatus?.running ? 'Running' : 'Offline'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Java {runtimeStatus?.javaVersion ?? 'Unknown'} ·{' '}
                {runtimeStatus?.loadedPlugins ?? 0} loaded plugins ·{' '}
                {runtimeStatus?.providerCount ?? 0} active providers
              </p>
            </div>
          </div>
          {diagnosticsOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {diagnosticsOpen && (
          <div className="border-t border-white/[0.07] bg-[#0B0D14] p-5 space-y-4">
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/[0.06] bg-[#11141D] p-3">
                <p className="text-slate-500">Java Version</p>
                <p className="mt-1 font-mono text-slate-200 truncate">
                  {runtimeStatus?.javaVersion ?? 'Not detected'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#11141D] p-3">
                <p className="text-slate-500">Java Executable</p>
                <p
                  title={runtimeStatus?.javaPath ?? ''}
                  className="mt-1 font-mono text-slate-200 truncate"
                >
                  {runtimeStatus?.javaPath ?? 'Auto-discover'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#11141D] p-3">
                <p className="text-slate-500">Loaded Plugins</p>
                <p className="mt-1 font-mono text-slate-200">
                  {runtimeStatus?.loadedPlugins ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#11141D] p-3">
                <p className="text-slate-500">Providers Registered</p>
                <p className="mt-1 font-mono text-slate-200">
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
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Terminal className="h-3.5 w-3.5 text-blue-400" />
                Live Sidecar stderr Logs
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadLogs}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11141D] px-2.5 py-1 text-xs text-slate-300 hover:bg-[#181C28]"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh Logs
                </button>
                <button
                  type="button"
                  disabled={restartingRuntime}
                  onClick={handleRestartRuntime}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-500 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-400 disabled:opacity-50"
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

            <pre className="max-h-52 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#07090D] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
              {logs.length > 0
                ? logs.join('\n')
                : 'No stderr log entries captured yet.'}
            </pre>
          </div>
        )}
      </section>

      {/* Repositories */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Repositories</h2>
          {repos.length > 0 && (
            <button
              type="button"
              disabled={refreshingAll}
              onClick={handleRefreshRepos}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingAll ? 'animate-spin' : ''}`}
              />
              Refresh All
            </button>
          )}
        </div>

        <form onSubmit={handleAddRepo} className="flex gap-2.5">
          <input
            type="url"
            value={repoUrlInput}
            onChange={(e) => setRepoUrlInput(e.target.value)}
            placeholder="Paste repository URL (https://.../repo.json or plugins.json)"
            className="h-10 flex-1 rounded-xl border border-white/10 bg-[#11141D] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={addingRepo || !repoUrlInput.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-500 px-4 text-xs font-semibold text-white hover:bg-blue-400 disabled:opacity-50"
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
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#11141D] p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {repo.name}
                  </p>
                  <p className="truncate text-xs text-slate-400">{repo.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveRepo(repo)}
                  title="Remove Repository"
                  className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Installed Plugins */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          Installed Extensions ({installed.length})
        </h2>
        {installed.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#11141D]/50 p-6 text-center text-xs text-slate-400">
            No plugins installed yet. Add a repository above or import a local{' '}
            <code className="text-blue-300">.cs3</code> file.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {installed.map((plugin) => {
              const updateCandidate = updatesMap.get(plugin.internalName);
              const busy = busyPluginId === plugin.internalName;

              return (
                <div
                  key={plugin.internalName}
                  className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-[#11141D] p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#090B10]">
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
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-slate-300">
                          v{plugin.version}
                        </span>
                        {plugin.language && (
                          <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] uppercase text-blue-300">
                            {plugin.language}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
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
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400"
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
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        plugin.enabled
                          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : 'border-white/10 bg-[#181C28] text-slate-400 hover:text-white'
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
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-400"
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
      <section className="space-y-3 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">
            Available Plugins ({filteredRepoPlugins.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter plugins..."
                className="h-8 rounded-lg border border-white/10 bg-[#11141D] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-500/60 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by language"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="h-8 rounded-lg border border-white/10 bg-[#11141D] px-2.5 text-xs text-slate-200 focus:outline-none"
            >
              {availableLanguages.map((l) => (
                <option key={l} value={l} className="bg-[#11141D]">
                  Lang: {l}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by media type"
              value={tvTypeFilter}
              onChange={(e) => setTvTypeFilter(e.target.value)}
              className="h-8 rounded-lg border border-white/10 bg-[#11141D] px-2.5 text-xs text-slate-200 focus:outline-none"
            >
              {availableTvTypes.map((t) => (
                <option key={t} value={t} className="bg-[#11141D]">
                  Type: {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingRepos ? (
          <div className="flex items-center justify-center py-12 text-slate-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-400" />
            <span className="text-xs">Loading repository catalogs...</span>
          </div>
        ) : filteredRepoPlugins.length === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-[#11141D]/50 p-6 text-center text-xs text-slate-400">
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
                  className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-[#11141D] p-3.5 transition-colors hover:border-white/15"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#090B10]">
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
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-slate-300">
                          v{plugin.version}
                        </span>
                        {plugin.language && (
                          <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] uppercase text-blue-300">
                            {plugin.language}
                          </span>
                        )}
                        {plugin.fileSize ? (
                          <span className="text-[10px] text-slate-500">
                            {formatBytes(plugin.fileSize)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {plugin.description || plugin.tvTypes.join(' · ')}
                      </p>
                    </div>
                  </div>

                  {existing && !isOutdated ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Installed
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleInstallOrUpdate(plugin)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-400 disabled:opacity-50"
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
    </div>
  );
}
