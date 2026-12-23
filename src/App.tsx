import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Lock, X } from 'lucide-react';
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
    <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
            t.tone === 'error'
              ? 'border-red-500/30 bg-[#1B1216]/95 text-red-200'
              : t.tone === 'success'
              ? 'border-emerald-500/30 bg-[#111A16]/95 text-emerald-200'
              : 'border-white/10 bg-[var(--bg-control)]/95 text-white'
          }`}
        >
          {t.tone === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          ) : t.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-[var(--accent-brand)]" />
          )}
          <span className="flex-1">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="rounded p-0.5 opacity-60 hover:opacity-100"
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
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-stage)] text-sm text-[var(--text-muted)]">
        Connecting to CloudStream Web...
      </div>
    );
  }

  if (!authenticated) {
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
        setError(err instanceof Error ? err.message : 'Login failed');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-stage)] p-6 text-[var(--text-primary)]">
        <form
          onSubmit={onSubmit}
          className="w-full max-w-sm rounded-3xl border border-white/10 bg-[var(--bg-surface)] p-7 shadow-2xl"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-brand)]/15 text-[var(--accent-brand)]">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">CloudStream Web</h1>
              <p className="text-xs text-[var(--text-muted)]">
                Enter your server password to continue
              </p>
            </div>
          </div>

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Server password"
            autoFocus
            className="mb-3 w-full rounded-xl border border-white/10 bg-[var(--bg-control)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-brand)]"
          />

          {error && (
            <div className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !password.trim()}
            className="w-full rounded-xl bg-[var(--accent-brand)] px-4 py-2.5 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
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
