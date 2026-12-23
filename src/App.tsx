import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Info, X } from 'lucide-react';
import * as api from './api/tauri';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';
import { Sidebar } from './components/Sidebar';
import { StreamExtractorModal } from './components/StreamExtractorModal';
import { TopBar } from './components/TopBar';
import { UpdateModal } from './components/UpdateModal';
import { VideoPlayer } from './components/VideoPlayer';
import { AppProvider, useApp } from './context/AppContext';
import { WatchTogetherProvider } from './context/WatchTogetherContext';
import { DetailsPage } from './pages/DetailsPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { ExtensionsPage } from './pages/ExtensionsPage';
import { GuidePage } from './pages/GuidePage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { WatchTogetherPage } from './pages/WatchTogetherPage';

function ToastOverlay() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      className="pointer-events-none fixed right-5 bottom-5 z-50 flex max-w-sm flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            t.tone === 'error'
              ? 'border-red-500/25 bg-[#191113] text-red-200'
              : t.tone === 'success'
              ? 'border-emerald-500/25 bg-[#101815] text-emerald-200'
              : 'border-white/10 bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          {t.tone === 'error' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
          ) : t.tone === 'success' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
          )}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(t.id)}
            className="rounded p-0.5 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function AppShell() {
  const {
    activeTab,
    selectedMedia,
    canGoBack,
    goBack,
    resumeTarget,
    closeResumeModal,
    activePlayback,
    startPlayback,
    closePlayback,
    uiLayout,
  } = useApp();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activePlayback) return;
      if (e.altKey && e.key === 'ArrowLeft' && canGoBack) {
        e.preventDefault();
        goBack();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (activePlayback) return;
      if (e.button === 3 && canGoBack) {
        e.preventDefault();
        goBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [activePlayback, canGoBack, goBack]);

  const renderMainView = () => {
    if (selectedMedia) {
      return (
        <DetailsPage
          key={`${selectedMedia.apiName}::${selectedMedia.url}`}
          apiName={selectedMedia.apiName}
          url={selectedMedia.url}
        />
      );
    }

    switch (activeTab) {
      case 'home':
        return <HomePage />;
      case 'search':
        return <SearchPage />;
      case 'library':
        return <LibraryPage />;
      case 'watch_together':
        return <WatchTogetherPage />;
      case 'extensions':
        return <ExtensionsPage />;
      case 'downloads':
        return <DownloadsPage />;
      case 'guide':
        return <GuidePage />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  return (
    <div
      data-layout={uiLayout}
      className="flex h-screen w-screen overflow-hidden bg-[var(--bg-stage)] text-[var(--text-primary)]"
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <main className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-stage)]">
          {renderMainView()}
        </main>
      </div>

      {resumeTarget && (
        <StreamExtractorModal
          apiName={resumeTarget.apiName}
          mediaUrl={resumeTarget.mediaUrl}
          title={resumeTarget.title}
          posterUrl={resumeTarget.posterUrl}
          episodeData={resumeTarget.episodeData}
          episodeName={resumeTarget.episodeName}
          season={resumeTarget.season}
          episode={resumeTarget.episode}
          episodes={resumeTarget.episodes}
          currentEpisodeIndex={resumeTarget.currentEpisodeIndex}
          startSecs={resumeTarget.startSecs}
          tvType={resumeTarget.tvType}
          externalIds={resumeTarget.externalIds}
          onClose={closeResumeModal}
        />
      )}

      {activePlayback && (
        <VideoPlayer
          session={activePlayback}
          onClose={closePlayback}
          onSessionChange={startPlayback}
        />
      )}

      <OnboardingGuideModal />
      <UpdateModal />
      <ToastOverlay />
    </div>
  );
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const [checked, setChecked] = useState(() => api.isTauriEnv());
  const [authenticated, setAuthenticated] = useState(() => api.isTauriEnv());
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (api.isTauriEnv()) return;
    let active = true;
    api
      .getAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthenticated(!status.authRequired || status.authenticated);
        setChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthenticated(true);
        setChecked(true);
      });

    const onAuthRequired = () => {
      api.resetWebEventStream();
      setAuthenticated(false);
      setChecked(true);
    };
    window.addEventListener('cs-auth-required', onAuthRequired);
    return () => {
      active = false;
      window.removeEventListener('cs-auth-required', onAuthRequired);
    };
  }, []);

  if (!checked) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-stage)]">
        <span className="font-mono text-xs tracking-wider text-[var(--text-muted)] uppercase">
          Connecting...
        </span>
      </div>
    );
  }

  if (!authenticated) {
    const hostLabel =
      typeof window !== 'undefined' ? window.location.host : 'self-hosted';

    const onSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!password.trim() || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await api.loginWithPassword(password);
        setPassword('');
        setAuthenticated(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid password');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="flex h-screen w-screen flex-col bg-[var(--bg-stage)] text-[var(--text-primary)]">
        <header className="flex h-14 items-center justify-between border-b border-[var(--border-hairline)] px-6">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              CloudStream
            </span>
            <span className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-[var(--text-secondary)] uppercase">
              Web
            </span>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            {hostLabel}
          </span>
        </header>

        <main className="flex flex-1 items-center justify-center px-6">
          <form
            onSubmit={onSubmit}
            className="w-full max-w-[360px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6"
          >
            <h1 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Sign in
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Private instance. Enter the server password to unlock extensions and playback.
            </p>

            <div className="mt-5 space-y-1.5">
              <label
                htmlFor="cs-login-password"
                className="block font-mono text-[11px] font-medium tracking-wider text-[var(--text-secondary)] uppercase"
              >
                Password
              </label>
              <input
                id="cs-login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••••••"
                autoComplete="current-password"
                autoFocus
                className="h-10 w-full rounded-lg border border-white/10 bg-[var(--bg-stage)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-white/30 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-red-500/25 bg-red-500/[0.08] px-3 py-2 text-xs text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !password.trim()}
              className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--pill-active-bg)] px-4 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>{submitting ? 'Verifying...' : 'Continue'}</span>
              {!submitting && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </form>
        </main>
      </div>
    );
  }

  return <>{children}</>;
}

export function App() {
  useEffect(() => {
    if (!api.isTauriEnv()) return;
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) &&
          e.shiftKey &&
          (key === 'I' || key === 'J' || key === 'C')) ||
        ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'U')
      ) {
        e.preventDefault();
      }
    };

    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  return (
    <ErrorBoundary>
      <AuthGate>
        <AppProvider>
          <WatchTogetherProvider>
            <AppShell />
          </WatchTogetherProvider>
        </AppProvider>
      </AuthGate>
    </ErrorBoundary>
  );
}

export default App;
