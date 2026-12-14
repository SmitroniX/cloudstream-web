import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Check,
  FolderOpen,
  Loader2,
  MonitorPlay,
  RefreshCw,
  Save,
} from 'lucide-react';
import * as api from '../api/tauri';
import { useApp } from '../context/AppContext';
import type {
  AppSettings,
  DetectedPlayer,
  PlayerMode,
} from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

const PLAYER_MODES: Array<{ id: PlayerMode; label: string; desc: string }> = [
  { id: 'builtin', label: 'Built-in Theater', desc: 'HLS.js + HTML5 player' },
  { id: 'mpv', label: 'mpv', desc: 'External player with IPC progress' },
  { id: 'vlc', label: 'VLC Media Player', desc: 'External VLC launcher' },
  { id: 'custom', label: 'Custom Executable', desc: 'User-defined binary path' },
];

const QUALITIES = [2160, 1080, 720, 480, 360];
const COLOR_SWATCHES = ['#FFFFFF', '#FDE047', '#60A5FA', '#4ADE80', '#F472B6'];

export function SettingsPage() {
  const { settings, updateSettings, notify } = useApp();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [detectedPlayers, setDetectedPlayers] = useState<DetectedPlayer[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const scanPlayers = async () => {
    setDetecting(true);
    try {
      const list = await api.detectExternalPlayers();
      setDetectedPlayers(list);
    } catch {
      setDetectedPlayers([]);
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    scanPlayers();
  }, []);

  const handleBrowsePath = async (
    field: 'customPlayerPath' | 'javaPath',
    title: string,
  ) => {
    if (!api.isTauriEnv()) {
      notify('File picker requires the Tauri desktop shell.', 'info');
      return;
    }
    const picked = await open({ multiple: false, title });
    if (picked && !Array.isArray(picked)) {
      setDraft((prev) => ({ ...prev, [field]: picked }));
    }
  };

  const handleBrowseDownloadDir = async () => {
    if (!api.isTauriEnv()) {
      notify('Directory picker requires the Tauri desktop shell.', 'info');
      return;
    }
    const picked = await open({
      directory: true,
      multiple: false,
      title: 'Select Downloads Directory',
    });
    if (picked && !Array.isArray(picked)) {
      setDraft((prev) => ({ ...prev, downloadDir: picked }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateSettings(draft);
      notify('Settings saved', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="h-full overflow-y-auto px-6 py-5 space-y-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Settings</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Configure playback engine, external players, subtitles, Java runtime, and storage.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-500 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-500/25 hover:bg-blue-400 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save Settings
        </button>
      </div>

      {/* Player Mode & External Players */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#11141D] p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MonitorPlay className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Playback Engine</h2>
          </div>
          <button
            type="button"
            disabled={detecting}
            onClick={scanPlayers}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`} />
            Scan Players
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {PLAYER_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setDraft((p) => ({ ...p, playerMode: mode.id }))}
              className={`rounded-xl border p-3 text-left transition-colors ${
                draft.playerMode === mode.id
                  ? 'border-blue-400/50 bg-blue-500/15'
                  : 'border-white/[0.07] bg-[#0B0D14] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  {mode.label}
                </span>
                {draft.playerMode === mode.id && (
                  <Check className="h-3.5 w-3.5 text-blue-400" />
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{mode.desc}</p>
            </button>
          ))}
        </div>

        {/* Detected External Players */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">
            Detected External Players
          </p>
          {detectedPlayers.length === 0 ? (
            <p className="text-xs text-slate-500">
              No external players (`mpv`, `vlc`, `ffplay`) detected on PATH or standard install locations.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {detectedPlayers.map((pl) => (
                <div
                  key={pl.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0B0D14] px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-100">{pl.name}</span>
                  <span className="max-w-[65%] truncate font-mono text-[11px] text-slate-400">
                    {pl.path}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Custom Player Executable Path
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft.customPlayerPath ?? ''}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    customPlayerPath: e.target.value || null,
                  }))
                }
                placeholder="Optional path to mpv / vlc / player binary"
                className="h-9 flex-1 rounded-lg border border-white/10 bg-[#0B0D14] px-3 text-xs text-white placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  handleBrowsePath('customPlayerPath', 'Select Player Executable')
                }
                className="rounded-lg border border-white/10 bg-[#181C28] px-3 text-xs text-slate-200 hover:border-white/25"
              >
                Browse
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Java Runtime Path Override (for .cs3 sidecar)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft.javaPath ?? ''}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    javaPath: e.target.value || null,
                  }))
                }
                placeholder="Auto-discover JAVA_HOME / PATH"
                className="h-9 flex-1 rounded-lg border border-white/10 bg-[#0B0D14] px-3 text-xs text-white placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleBrowsePath('javaPath', 'Select Java Binary')}
                className="rounded-lg border border-white/10 bg-[#181C28] px-3 text-xs text-slate-200 hover:border-white/25"
              >
                Browse
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Subtitle Styling & Live Preview */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#11141D] p-5 space-y-5">
        <h2 className="text-sm font-semibold text-white">Subtitle Appearance</h2>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">Font Size</span>
              <span className="font-mono text-slate-400">
                {draft.subtitleFontSize}px
              </span>
            </div>
            <input
              type="range"
              min={12}
              max={36}
              value={draft.subtitleFontSize}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  subtitleFontSize: Number(e.target.value),
                }))
              }
              className="w-full accent-blue-500"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">Background Opacity</span>
              <span className="font-mono text-slate-400">
                {Math.round(draft.subtitleBgOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={draft.subtitleBgOpacity}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  subtitleBgOpacity: Number(e.target.value),
                }))
              }
              className="w-full accent-blue-500"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-medium text-slate-300">
              Text Color
            </span>
            <div className="flex items-center gap-2">
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, subtitleColor: hex }))}
                  className={`h-7 w-7 rounded-full border-2 transition-transform ${
                    draft.subtitleColor.toUpperCase() === hex
                      ? 'scale-110 border-blue-400'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                aria-label="Custom subtitle color"
                value={draft.subtitleColor}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, subtitleColor: e.target.value }))
                }
                className="h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent"
              />
            </div>
          </div>
        </div>

        {/* Live Subtitle Preview */}
        <div className="relative flex h-28 items-end justify-center overflow-hidden rounded-xl border border-white/[0.06] bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#090B10] p-4">
          <span
            className="rounded px-3 py-1 font-medium"
            style={{
              fontSize: `${draft.subtitleFontSize}px`,
              color: draft.subtitleColor,
              backgroundColor: `rgba(0, 0, 0, ${draft.subtitleBgOpacity})`,
            }}
          >
            CloudStream Desktop subtitle preview
          </span>
        </div>
      </section>

      {/* Preferences & Storage */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#11141D] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">
          Preferences & Downloads
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Preferred Quality
            </label>
            <select
              value={draft.preferredQuality}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  preferredQuality: Number(e.target.value),
                }))
              }
              className="h-9 w-full rounded-lg border border-white/10 bg-[#0B0D14] px-3 text-xs text-white focus:border-blue-500/60 focus:outline-none"
            >
              {QUALITIES.map((q) => (
                <option key={q} value={q} className="bg-[#11141D]">
                  {q === 2160 ? '4K (2160p)' : `${q}p`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Preferred Subtitle / Provider Language
            </label>
            <input
              type="text"
              value={draft.preferredLanguage}
              onChange={(e) =>
                setDraft((p) => ({ ...p, preferredLanguage: e.target.value }))
              }
              placeholder="en"
              className="h-9 w-full rounded-lg border border-white/10 bg-[#0B0D14] px-3 text-xs text-white focus:border-blue-500/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Downloads Directory
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft.downloadDir}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, downloadDir: e.target.value }))
                }
                placeholder="Default app downloads directory"
                className="h-9 flex-1 rounded-lg border border-white/10 bg-[#0B0D14] px-3 text-xs text-white focus:border-blue-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleBrowseDownloadDir}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#181C28] px-3 text-xs text-slate-200 hover:border-white/25"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <label className="flex items-center gap-3 pt-1 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.autoUpdatePlugins}
            onChange={(e) =>
              setDraft((p) => ({ ...p, autoUpdatePlugins: e.target.checked }))
            }
            className="h-4 w-4 rounded accent-blue-500"
          />
          Automatically check for extension updates on startup
        </label>
      </section>
    </form>
  );
}
