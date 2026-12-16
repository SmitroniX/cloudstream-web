import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { GUIDE_REPLAY_EVENT } from '../components/OnboardingGuideModal';
import { useApp } from '../context/AppContext';
import { GUIDE_SECTIONS, KEYBOARD_SHORTCUTS } from '../data/guideSteps';
import type { DnsProvider } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

const DNS_CHOICES: Array<{ id: DnsProvider; label: string; note: string }> = [
  { id: 'system', label: 'System Default', note: 'Use your device DNS' },
  { id: 'cloudflare', label: 'Cloudflare 1.1.1.1', note: 'Fast encrypted DoH bypass' },
  { id: 'adguard', label: 'AdGuard DoH', note: 'Encrypted DNS + ad filter' },
  { id: 'google', label: 'Google 8.8.8.8', note: 'Global DoH resolver' },
];

export function GuidePage() {
  const { settings, updateSettings, setActiveTab, notify } = useApp();
  const [selectedId, setSelectedId] = useState<string>(GUIDE_SECTIONS[0].id);
  const [savingDns, setSavingDns] = useState<DnsProvider | null>(null);

  const activeSection =
    GUIDE_SECTIONS.find((s) => s.id === selectedId) ?? GUIDE_SECTIONS[0];

  const handleApplyDns = async (dns: DnsProvider, label: string) => {
    if (savingDns || settings.dnsProvider === dns) return;
    setSavingDns(dns);
    try {
      await updateSettings({ ...settings, dnsProvider: dns });
      notify(`DNS switched to ${label}`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setSavingDns(null);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Minimal Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold text-white">Guide &amp; Help</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Setup steps, ISP block bypass, Watch Together, and shortcuts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(GUIDE_REPLAY_EVENT))}
          className="rounded-lg border border-white/10 bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
        >
          Run Setup
        </button>
      </div>

      {/* Clean 2-Column Documentation Layout */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Topic Index */}
        <nav
          aria-label="Guide topics"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/[0.06] px-4 py-3 md:w-52 md:flex-col md:border-r md:border-b-0 md:px-3 md:py-5"
        >
          {GUIDE_SECTIONS.map((sec) => {
            const active = sec.id === activeSection.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSelectedId(sec.id)}
                className={`shrink-0 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                  active
                    ? 'bg-white/[0.08] font-semibold text-white'
                    : 'text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                {sec.title}
              </button>
            );
          })}
        </nav>

        {/* Right Reading Pane */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="max-w-xl space-y-6">
            <div>
              <h2 className="text-base font-semibold text-white">
                {activeSection.title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {activeSection.summary}
              </p>
            </div>

            {activeSection.items.length > 0 && (
              <dl className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {activeSection.items.map((item) => (
                  <div key={item.label} className="py-4">
                    <dt className="text-xs font-semibold text-white">{item.label}</dt>
                    <dd className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {item.detail}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {/* Inline Quick Controls per topic */}
            {activeSection.id === 'extensions' && (
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('extensions')}
                  className="rounded-lg bg-[var(--pill-active-bg)] px-4 py-2 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
                >
                  Open Extensions
                </button>
              </div>
            )}

            {activeSection.id === 'isp-bypass' && (
              <div className="space-y-4 border-t border-white/[0.06] pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Encrypted DNS Resolver
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Active: {settings.dnsProvider}
                  </span>
                </div>

                <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)]">
                  {DNS_CHOICES.map((opt) => {
                    const active = settings.dnsProvider === opt.id;
                    const busy = savingDns === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={busyDnsDisabled(savingDns)}
                        onClick={() => handleApplyDns(opt.id, opt.label)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-60"
                      >
                        <div>
                          <p className="text-xs font-medium text-white">{opt.label}</p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {opt.note}
                          </p>
                        </div>
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-secondary)]" />
                        ) : active ? (
                          <Check className="h-4 w-4 text-white" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('extensions')}
                    className="rounded-lg border border-white/10 bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    Extension Domain Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="rounded-lg border border-white/10 bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    Network Settings
                  </button>
                </div>
              </div>
            )}

            {activeSection.id === 'watch-together' && (
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('watch_together')}
                  className="rounded-lg bg-[var(--pill-active-bg)] px-4 py-2 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
                >
                  Open Watch Together
                </button>
              </div>
            )}

            {activeSection.id === 'shortcuts' && (
              <div className="divide-y divide-white/[0.06] border-t border-b border-white/[0.06]">
                {KEYBOARD_SHORTCUTS.map((sc) => (
                  <div
                    key={sc.keys}
                    className="flex items-center justify-between gap-4 py-2.5 text-xs"
                  >
                    <span className="text-[var(--text-secondary)]">{sc.action}</span>
                    <kbd className="shrink-0 rounded-md border border-white/10 bg-[var(--bg-control)] px-2 py-0.5 font-mono text-[11px] text-white">
                      {sc.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function busyDnsDisabled(savingDns: DnsProvider | null): boolean {
  return savingDns !== null;
}
