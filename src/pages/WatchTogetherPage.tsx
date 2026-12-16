import { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Film,
  Globe,
  Loader2,
  LogOut,
  MessageSquare,
  Play,
  Radio,
  Send,
  ShieldCheck,
  Users,
  Wifi,
} from 'lucide-react';
import { ProxiedImage } from '../components/ProxiedImage';
import { useApp } from '../context/AppContext';
import {
  useWatchTogether,
  type WatchTogetherMode,
} from '../context/WatchTogetherContext';
import { formatDuration } from '../utils/format';

const QUICK_EMOJIS = ['🔥', '😂', '😱', '❤️', '👏'];

export function WatchTogetherPage() {
  const { setActiveTab, openMediaDetails, notify } = useApp();
  const wt = useWatchTogether();

  const [hostMode, setHostMode] = useState<WatchTogetherMode>('p2p');
  const [nameInput, setNameInput] = useState(wt.displayName || 'Viewer');
  const [guestControlDraft, setGuestControlDraft] = useState(true);
  const [joinInput, setJoinInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [launchingMedia, setLaunchingMedia] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hostMode === 'p2p') {
      await wt.createP2PRoom(nameInput, guestControlDraft);
    } else {
      await wt.createLanRoom(nameInput, guestControlDraft);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinInput.trim()) return;
    await wt.joinRoom(joinInput, nameInput);
  };

  const handleCopyInvite = async () => {
    if (!wt.inviteString) return;
    try {
      await navigator.clipboard.writeText(wt.inviteString);
      setCopiedInvite(true);
      notify('Invite copied to clipboard', 'success');
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      notify('Failed to copy invite', 'error');
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    wt.sendChat(chatInput);
    setChatInput('');
  };

  const handlePlaySynced = async () => {
    if (!wt.roomMedia) return;
    setLaunchingMedia(true);
    try {
      await wt.loadRoomMediaNow(wt.roomMedia);
    } finally {
      setLaunchingMedia(false);
    }
  };

  if (!wt.connected) {
    return (
      <div className="h-full overflow-y-auto px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-white">
              <Users className="h-5 w-5 text-[var(--accent-brand)]" />
              Watch Together
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Sync movies, series &amp; anime in real time with friends over the Internet (P2P Room Code) or your local Wi-Fi network (LAN WebSocket).
            </p>
          </div>
        </div>

        {/* Display Name */}
        <div className="max-w-md rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-4">
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Your Display Name
          </label>
          <input
            type="text"
            maxLength={32}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="e.g. Alex"
            className="h-10 w-full rounded-xl bg-[var(--bg-control)] px-3.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-brand)]"
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Host Card */}
          <form
            onSubmit={handleCreate}
            className="flex flex-col justify-between space-y-5 rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-6"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">Create a Watch Party</h2>
                <span className="rounded-full bg-[var(--accent-brand-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-brand)]">
                  Host
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setHostMode('p2p')}
                  className={`flex items-center gap-2 rounded-2xl border p-3 text-left transition-all ${
                    hostMode === 'p2p'
                      ? 'border-[var(--accent-brand)] bg-[var(--accent-brand-soft)]'
                      : 'border-white/[0.06] bg-[var(--bg-stage)] hover:border-white/15'
                  }`}
                >
                  <Globe className="h-4 w-4 shrink-0 text-[var(--accent-brand)]" />
                  <div>
                    <p className="text-xs font-semibold text-white">Internet P2P</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">
                      Short code (CS-XXXXXX)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setHostMode('lan')}
                  className={`flex items-center gap-2 rounded-2xl border p-3 text-left transition-all ${
                    hostMode === 'lan'
                      ? 'border-[var(--accent-brand)] bg-[var(--accent-brand-soft)]'
                      : 'border-white/[0.06] bg-[var(--bg-stage)] hover:border-white/15'
                  }`}
                >
                  <Wifi className="h-4 w-4 shrink-0 text-[var(--accent-brand)]" />
                  <div>
                    <p className="text-xs font-semibold text-white">Same Wi-Fi / LAN</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">
                      Zero external relay
                    </p>
                  </div>
                </button>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-2xl bg-[var(--bg-stage)] px-4 py-3 text-xs">
                <div>
                  <p className="font-medium text-white">Allow guests to control playback</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Anyone in the room can play, pause, seek, or switch episodes.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={guestControlDraft}
                  onChange={(e) => setGuestControlDraft(e.target.checked)}
                  className="h-4 w-4 accent-[#F5B82E]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={wt.connecting}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-brand)] text-sm font-semibold text-[#14171C] transition-colors hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
            >
              {wt.connecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Radio className="h-4 w-4" />
              )}
              Start Watch Party
            </button>
          </form>

          {/* Join Card */}
          <form
            onSubmit={handleJoin}
            className="flex flex-col justify-between space-y-5 rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-6"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">Join a Watch Party</h2>
                <span className="rounded-full bg-[var(--bg-control)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  Guest
                </span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Room Code or LAN WebSocket URL
                </label>
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="CS-ABC123  or  ws://192.168.1.10:54321/ws/watch-together/..."
                  className="h-11 w-full rounded-xl bg-[var(--bg-control)] px-3.5 font-mono text-xs text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-brand)]"
                />
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  Automatically detects P2P room codes (<code className="text-[var(--accent-brand)]">CS-XXXXXX</code>) and LAN URLs (<code className="text-[var(--accent-brand)]">ws://...</code>).
                </p>
              </div>

              {wt.error && (
                <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {wt.error}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={wt.connecting || !joinInput.trim()}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--pill-active-bg)] text-sm font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {wt.connecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Users className="h-4 w-4" />
              )}
              Join Room
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-6 py-6 space-y-6">
      {/* Room Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Radio className="h-5 w-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-white">
                Party {wt.roomCode}
              </h1>
              <span className="rounded-full bg-[var(--accent-brand-soft)] px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--accent-brand)]">
                {wt.mode === 'p2p' ? 'Internet P2P' : 'LAN WebSocket'}
              </span>
              {wt.rttMs != null && (
                <span className="rounded-full bg-[var(--bg-control)] px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                  {wt.rttMs} ms
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-[var(--text-secondary)]">
              Share: {wt.inviteString}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-4 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)]"
          >
            {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedInvite ? 'Copied Invite' : 'Copy Invite'}
          </button>
          <button
            type="button"
            onClick={wt.leaveRoom}
            className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/25"
          >
            <LogOut className="h-3.5 w-3.5" />
            Leave
          </button>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 cols: Synced Playback + Participants */}
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Now Playing in Room</h2>
              {wt.isHost && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                  <span>Guest controls</span>
                  <input
                    type="checkbox"
                    checked={wt.allowGuestControl}
                    onChange={(e) => wt.setGuestControl(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#F5B82E]"
                  />
                </label>
              )}
            </div>

            {wt.roomMedia ? (
              <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--bg-stage)] p-4">
                <div className="h-24 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                  <ProxiedImage
                    src={wt.roomMedia.posterUrl}
                    alt={wt.roomMedia.title}
                    fallback={<Film className="h-5 w-5 opacity-30" />}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold text-white">
                    {wt.roomMedia.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {wt.roomMedia.apiName}
                    {wt.roomMedia.episodeName ? ` · ${wt.roomMedia.episodeName}` : ''}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[var(--accent-brand)]">
                    {wt.roomPlaying ? 'Playing' : 'Paused'} @ {formatDuration(wt.roomPositionSecs)} ({wt.roomPlaybackRate}x)
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={launchingMedia}
                    onClick={handlePlaySynced}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-4 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
                  >
                    {launchingMedia ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    Join Playback
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openMediaDetails(wt.roomMedia!.apiName, wt.roomMedia!.mediaUrl)
                    }
                    className="rounded-full bg-[var(--bg-control)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
                  >
                    Details
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[var(--bg-stage)] p-6 text-center space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  No video is synced yet. Open any movie or episode and hit Play or &ldquo;Watch Together&rdquo; — it will automatically sync with everyone here.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('home')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--bg-control-hover)]"
                >
                  Browse Home Catalog
                </button>
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5 space-y-3">
            <h2 className="text-sm font-bold text-white">
              Viewers ({wt.participants.length})
            </h2>
            <div className="flex flex-wrap gap-2.5">
              {wt.participants.map((p) => (
                <div
                  key={p.id}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-stage)] px-3.5 py-1.5 text-xs"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span className="font-medium text-white">
                    {p.name}
                    {p.id === wt.clientId ? ' (You)' : ''}
                  </span>
                  {p.isHost && <Crown className="h-3.5 w-3.5 text-[var(--accent-brand)]" />}
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Col: Live Party Chat & Reactions */}
        <section className="flex min-h-[360px] flex-col rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <MessageSquare className="h-4 w-4 text-[var(--accent-brand)]" />
              Party Chat
            </h2>
            <div className="flex items-center gap-1">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => wt.sendReaction(em)}
                  className="rounded-full px-1.5 py-0.5 text-sm transition-transform hover:scale-125"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto rounded-2xl bg-[var(--bg-stage)] p-3 text-xs">
            {wt.chatMessages.length === 0 ? (
              <p className="py-10 text-center text-[var(--text-muted)]">
                Say hi to your watch party!
              </p>
            ) : (
              wt.chatMessages.map((m) => (
                <div
                  key={m.id}
                  className={m.system ? 'text-center text-[11px] italic text-[var(--text-muted)]' : ''}
                >
                  {!m.system && (
                    <span className="mr-1.5 font-semibold text-[var(--accent-brand)]">
                      {m.senderName}:
                    </span>
                  )}
                  <span className={m.system ? '' : 'text-[var(--text-primary)]'}>
                    {m.text}
                  </span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Send a message..."
              className="h-9 min-w-0 flex-1 rounded-full bg-[var(--bg-control)] px-3.5 text-xs text-white placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!chatInput.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-brand)] text-[#14171C] hover:bg-[var(--accent-brand-hover)] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
