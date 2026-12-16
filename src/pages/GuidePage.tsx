import { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Globe,
  Keyboard,
  Loader2,
  PlayCircle,
  Puzzle,
  Settings,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { GUIDE_REPLAY_EVENT } from '../components/OnboardingGuideModal';
import { useApp } from '../context/AppContext';
import { GUIDE_SECTIONS, KEYBOARD_SHORTCUTS } from '../data/guideSteps';
import type { DnsProvider } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

const QUICK_DNS_OPTIONS: Array<{ id: DnsProvider; label: string; desc: string }> = [
  { id: 'cloudflare', label: 'Cloudflare (1.1.1.1)', desc: 'Fastest DoH bypass for most ISP blocks' },
  { id: 'adguard', label: 'AdGuard DoH', desc: 'Encrypted DNS + tracker & ad filtering' },
  { id: 'google', label: 'Google (8.8.8.8)', desc: 'Reliable global DNS-over-HTTPS resolver' },
  { id: 'system', label: 'System Default', desc: 'Use OS/router DNS without DoH tunneling' },
];

export function GuidePage() {
  const { settings, updateSettings, setActiveTab, notify } = useApp();
  const [selectedId, setSelectedId] = useState<string>(GUIDE_SECTIONS[0].id);
  const [savingDns, setSavingDns] = useState<DnsProvider | null>(null);

  const handleApplyDns = async (dns: DnsProvider, label: string) => {
    setSavingDns(dns);
    try {
      await updateSettings({ ...settings, dnsProvider: dns });
      notify(`Active DNS switched to ${label}`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setSavingDns(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6 space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-white">
            <BookOpen className="h-5 w-5 text-[var(--accent-brand)]" />
            App Guide, Extension Setup &amp; ISP Bypass
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Step-by-step walkthrough for installing repositories, bypassing ISP DNS blocks, Watch Together, and keyboard controls.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(GUIDE_REPLAY_EVENT))}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-brand)] px-4 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)]"
        >
          <PlayCircle className="h-4 w-4" />
          Replay Welcome Tour
        </button>
      </div>

      {/* Topic Pills */}
      <div className="flex flex-wrap gap-2">
        {GUIDE_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setSelectedId(sec.id)}
            className={`rounded-full px-4 py-1.5 text-xs transition-colors ${
              selectedId === sec.id
                ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                : 'bg-[var(--bg-control)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
            }`}
          >
            {sec.title}
          </button>
        ))}
      </div>

      {/* Quick 1-Click ISP Bypass & Setup Actions */}
      <section className="rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">
              Quick ISP Block Bypass (Encrypted DNS over HTTPS)
            </h2>
          </div>
          <span className="rounded-full bg-emerald-500/15 px-3 py-0.5 text-[11px] font-semibold uppercase text-emerald-300">
            Active: {settings.dnsProvider}
          </span>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          If providers show empty results or fail to load because your ISP blocks streaming domains, switch your encrypted DNS resolver in one click below:
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_DNS_OPTIONS.map((opt) => {
            const active = settings.dnsProvider === opt.id;
            const busy = savingDns === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busy}
                onClick={() => handleApplyDns(opt.id, opt.label)}
                className={`rounded-2xl border p-3.5 text-left transition-all ${
                  active
                    ? 'border-[var(--accent-brand)] bg-[var(--accent-brand-soft)]'
                    : 'border-white/[0.06] bg-[var(--bg-stage)] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{opt.label}</span>
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-brand)]" />
                  ) : active ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('extensions')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
          >
            <Puzzle className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
            Manage Extensions &amp; Domains
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
          >
            <Settings className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            Configure HTTP Proxy / User-Agent
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('watch_together')}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
          >
            <Users className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
            Open Watch Together
          </button>
        </div>
      </section>

      {/* Walkthrough Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {GUIDE_SECTIONS.map((sec) => {
          const highlighted = sec.id === selectedId;
          return (
            <section
              key={sec.id}
              className={`rounded-3xl border p-6 space-y-4 transition-colors ${
                highlighted
                  ? 'border-[var(--accent-brand)]/50 bg-[var(--bg-sidebar)]'
                  : 'border-white/[0.06] bg-[var(--bg-sidebar)]'
              }`}
            >
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-brand)]">
                  {sec.badge}
                </span>
                <h3 className="mt-0.5 text-base font-bold text-white">{sec.title}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{sec.subtitle}</p>
              </div>

              <div className="space-y-2.5">
                {sec.bullets.map((b) => (
                  <div key={b.heading} className="rounded-2xl bg-[var(--bg-stage)] p-3.5">
                    <div className="flex items-start gap-2">
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
                      <div>
                        <p className="text-xs font-semibold text-white">{b.heading}</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {b.detail}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        {/* Keyboard Shortcuts Cheat Sheet */}
        <section className="rounded-3xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent-brand)]" />
            <h3 className="text-base font-bold text-white">Keyboard &amp; Mouse Shortcuts</h3>
          </div>
          <div className="space-y-2">
            {KEYBOARD_SHORTCUTS.map((sc) => (
              <div
                key={sc.keys}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-stage)] px-3.5 py-2.5 text-xs"
              >
                <span className="text-[var(--text-secondary)]">{sc.action}</span>
                <kbd className="shrink-0 rounded-lg bg-[var(--bg-control)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--accent-brand)]">
                  {sc.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
