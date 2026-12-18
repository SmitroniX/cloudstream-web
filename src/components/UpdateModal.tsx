import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { ArrowRight, Download, ExternalLink, Loader2, Sparkles, X } from 'lucide-react';
import * as api from '../api/tauri';
import { useApp } from '../context/AppContext';
import type { UpdateCheckResult, UpdateDownloadProgress } from '../types/cloudstream';
import { extractErrorMessage, formatBytes } from '../utils/format';

export const CHECK_UPDATE_EVENT = 'cs-check-app-update';

interface ChangelogLine {
  kind: 'heading' | 'bullet' | 'text';
  text: string;
}

function formatVersionLabel(version: string): string {
  const trimmed = version.trim();
  if (!trimmed) return 'v0.0.0';
  return trimmed.startsWith('v') || trimmed.startsWith('V')
    ? `v${trimmed.slice(1)}`
    : `v${trimmed}`;
}

function formatPublishedDate(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

function parseReleaseNotes(notes: string): ChangelogLine[] {
  const lines = notes.split(/\r?\n/);
  const parsed: ChangelogLine[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;

    const headingMatch = /^#{1,6}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const text = cleanInlineMarkdown(headingMatch[1]);
      if (text) parsed.push({ kind: 'heading', text });
      continue;
    }

    const bulletMatch = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      const text = cleanInlineMarkdown(bulletMatch[1]);
      if (text) parsed.push({ kind: 'bullet', text });
      continue;
    }

    const cleaned = cleanInlineMarkdown(trimmed);
    if (cleaned) {
      parsed.push({ kind: 'text', text: cleaned });
    }
  }

  return parsed;
}

export function UpdateModal() {
  const { settings, settingsLoaded, updateSettings, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  const autoCheckedRef = useRef(false);
  const manualCheckingRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Listen to backend download/install progress events
  useEffect(() => {
    if (!api.isTauriEnv()) return;
    let disposed = false;
    let unlistenFn: (() => void) | null = null;

    listen<UpdateDownloadProgress>('app-update-progress', (event) => {
      if (disposed || !event.payload) return;
      const payload = event.payload;
      setProgress(payload);
      if (payload.stage === 'error') {
        setDownloading(false);
        setInstallError(payload.message || 'Update installation failed.');
      } else if (payload.stage === 'installing') {
        setDownloading(true);
        setInstallError(null);
      }
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlistenFn = unlisten;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (unlistenFn) unlistenFn();
    };
  }, []);

  // Auto-check once ~3s after settingsLoaded when autoCheckUpdates is enabled
  useEffect(() => {
    if (!settingsLoaded || autoCheckedRef.current) return;
    autoCheckedRef.current = true;

    if (!settingsRef.current.autoCheckUpdates || !api.isTauriEnv()) return;

    const timer = window.setTimeout(() => {
      if (!settingsRef.current.autoCheckUpdates) return;
      api
        .checkAppUpdate()
        .then((res) => {
          if (!res.updateAvailable) return;
          if (res.latestVersion === settingsRef.current.skippedUpdateVersion) {
            return;
          }
          setUpdateInfo(res);
          setProgress(null);
          setInstallError(null);
          setDownloading(false);
          setOpen(true);
        })
        .catch(() => {
          // Silent on automatic background startup checks
        });
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [settingsLoaded]);

  // Manual check trigger via CHECK_UPDATE_EVENT
  useEffect(() => {
    const onManualCheck = () => {
      if (manualCheckingRef.current) return;
      manualCheckingRef.current = true;

      api
        .checkAppUpdate()
        .then((res) => {
          if (res.updateAvailable) {
            setUpdateInfo(res);
            setProgress(null);
            setInstallError(null);
            setDownloading(false);
            setOpen(true);
          } else {
            notify(`You're up to date (v${res.currentVersion})`, 'success');
          }
        })
        .catch((err) => {
          notify(extractErrorMessage(err), 'error');
        })
        .finally(() => {
          manualCheckingRef.current = false;
        });
    };

    window.addEventListener(CHECK_UPDATE_EVENT, onManualCheck);
    return () => window.removeEventListener(CHECK_UPDATE_EVENT, onManualCheck);
  }, [notify]);

  const handleClose = useCallback(() => {
    if (downloading) return;
    setOpen(false);
  }, [downloading]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !downloading) {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, downloading, handleClose]);

  const changelogLines = useMemo(
    () => parseReleaseNotes(updateInfo?.releaseNotes ?? ''),
    [updateInfo?.releaseNotes],
  );

  if (!open || !updateInfo) return null;

  const publishedDate = formatPublishedDate(updateInfo.publishedAt);
  const hasDirectInstaller = Boolean(updateInfo.downloadUrl && updateInfo.assetName);

  const handleDownloadAndInstall = async () => {
    if (downloading) return;

    if (!updateInfo.downloadUrl || !updateInfo.assetName) {
      if (updateInfo.releaseUrl) {
        window.open(updateInfo.releaseUrl, '_blank', 'noopener,noreferrer');
      }
      setOpen(false);
      return;
    }

    setDownloading(true);
    setInstallError(null);
    setProgress({
      stage: 'downloading',
      downloadedBytes: 0,
      totalBytes: updateInfo.assetSize ?? null,
      percent: 0,
      message: `Downloading ${updateInfo.assetName}...`,
    });

    try {
      await api.downloadAndInstallUpdate(updateInfo.downloadUrl, updateInfo.assetName);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setDownloading(false);
      setInstallError(msg);
      notify(msg, 'error');
    }
  };

  const handleSkipVersion = async () => {
    if (downloading) return;
    const versionToSkip = updateInfo.latestVersion;
    setOpen(false);
    try {
      await updateSettings({
        ...settingsRef.current,
        skippedUpdateVersion: versionToSkip,
      });
      notify(`Skipped ${formatVersionLabel(versionToSkip)}`, 'info');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const pct = Math.max(0, Math.min(100, progress?.percent ?? 0));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Update available"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="flex w-full max-w-lg flex-col rounded-2xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Update Available</h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                A new version of CloudStream Desktop is ready
              </p>
            </div>
          </div>
          {!downloading && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close update dialog"
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {/* Version Pills & Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-[var(--bg-control)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                {formatVersionLabel(updateInfo.currentVersion)}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span className="rounded-md bg-[var(--accent-brand-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-brand)]">
                {formatVersionLabel(updateInfo.latestVersion)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              {publishedDate && <span>{publishedDate}</span>}
              {publishedDate && updateInfo.assetSize ? <span>·</span> : null}
              {updateInfo.assetSize ? (
                <span>{formatBytes(updateInfo.assetSize)}</span>
              ) : null}
            </div>
          </div>

          {/* Release Title & Changelog */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-medium text-white">
                {updateInfo.releaseName ||
                  `CloudStream Desktop ${formatVersionLabel(updateInfo.latestVersion)}`}
              </h3>
              {updateInfo.releaseUrl && (
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white"
                >
                  Release page
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] px-3.5 py-3">
              {changelogLines.length > 0 ? (
                changelogLines.map((line, idx) => {
                  if (line.kind === 'heading') {
                    return (
                      <p
                        key={idx}
                        className="pt-1.5 text-xs font-semibold text-white first:pt-0"
                      >
                        {line.text}
                      </p>
                    );
                  }
                  if (line.kind === 'bullet') {
                    return (
                      <div
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[var(--text-secondary)]"
                      >
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent-brand)]" />
                        <span>{line.text}</span>
                      </div>
                    );
                  }
                  return (
                    <p
                      key={idx}
                      className="text-xs leading-relaxed text-[var(--text-secondary)]"
                    >
                      {line.text}
                    </p>
                  );
                })
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Bug fixes, stability improvements, and performance updates.
                </p>
              )}
            </div>
          </div>

          {/* Live Download & Install Progress */}
          {(downloading || progress) && !installError && (
            <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-medium text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-brand)]" />
                  {progress?.message || 'Preparing update...'}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                  {pct}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-control)]">
                <div
                  className="h-full rounded-full bg-[var(--accent-brand)] transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              {progress && progress.downloadedBytes > 0 && (
                <p className="text-[11px] tabular-nums text-[var(--text-muted)]">
                  {formatBytes(progress.downloadedBytes)}
                  {progress.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                </p>
              )}
            </div>
          )}

          {installError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {installError}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            disabled={downloading}
            onClick={handleSkipVersion}
            className="text-xs text-[var(--text-secondary)] transition-colors hover:text-white disabled:opacity-40"
          >
            Skip This Version
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={handleClose}
              className="rounded-lg bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)] disabled:opacity-40"
            >
              Later
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadAndInstall}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--pill-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {downloading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {progress?.stage === 'installing' ? 'Installing...' : 'Downloading...'}
                </>
              ) : (
                <>
                  {hasDirectInstaller ? (
                    <Download className="h-3.5 w-3.5" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                  Download &amp; Install
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
