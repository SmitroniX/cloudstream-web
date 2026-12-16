import { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Puzzle,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { GUIDE_SECTIONS } from '../data/guideSteps';
import type { DnsProvider } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

export const GUIDE_REPLAY_EVENT = 'cs-open-onboarding-guide';

export function OnboardingGuideModal() {
  const { settings, updateSettings, setActiveTab, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [busyDns, setBusyDns] = useState(false);

  // Open automatically once on first launch when onboarding has not been completed
  useEffect(() => {
    if (!settings.hasCompletedOnboarding) {
      setOpen(true);
    }
  }, [settings.hasCompletedOnboarding]);

  // Allow manual replay from Guide & Help page
  useEffect(() => {
    const onReplay = () => {
      setStepIdx(0);
      setOpen(true);
    };
    window.addEventListener(GUIDE_REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(GUIDE_REPLAY_EVENT, onReplay);
  }, []);

  if (!open) return null;

  const step = GUIDE_SECTIONS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === GUIDE_SECTIONS.length - 1;

  const markCompleteAndClose = async () => {
    setOpen(false);
    if (!settings.hasCompletedOnboarding) {
      try {
        await updateSettings({ ...settings, hasCompletedOnboarding: true });
      } catch {
        // non-fatal
      }
    }
  };

  const applyDnsQuickFix = async (provider: DnsProvider, label: string) => {
    setBusyDns(true);
    try {
      await updateSettings({
        ...settings,
        dnsProvider: provider,
      });
      notify(`Enabled ${label} DNS over HTTPS`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyDns(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-brand)]">
                {step.badge} · Interactive Setup Guide
              </span>
              <h2 className="text-base font-bold text-white">{step.title}</h2>
            </div>
          </div>

          <button
            type="button"
            onClick={markCompleteAndClose}
            title="Skip guide"
            className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {step.subtitle}
          </p>

          <div className="space-y-3">
            {step.bullets.map((b) => (
              <div
                key={b.heading}
                className="rounded-2xl border border-white/[0.06] bg-[var(--bg-stage)] p-4"
              >
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-brand)]" />
                  <div>
                    <h3 className="text-xs font-semibold text-white">{b.heading}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {b.detail}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Step-specific quick action shortcuts */}
          {step.id === 'extensions' && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--accent-brand-soft)] p-3.5">
              <span className="flex-1 text-xs font-medium text-white">
                Ready to add your first streaming provider?
              </span>
              <button
                type="button"
                onClick={async () => {
                  await markCompleteAndClose();
                  setActiveTab('extensions');
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-4 py-1.5 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)]"
              >
                <Puzzle className="h-3.5 w-3.5" />
                Open Extensions
              </button>
            </div>
          )}

          {step.id === 'isp-bypass' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
              <div className="flex items-center gap-2 text-xs text-white">
                <Shield className="h-4 w-4 text-emerald-400" />
                <span>
                  Current DNS: <strong className="uppercase">{settings.dnsProvider}</strong>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyDns || settings.dnsProvider === 'cloudflare'}
                  onClick={() => applyDnsQuickFix('cloudflare', 'Cloudflare 1.1.1.1')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-[#14171C] hover:bg-emerald-400 disabled:opacity-60"
                >
                  {settings.dnsProvider === 'cloudflare' && (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {settings.dnsProvider === 'cloudflare'
                    ? 'Cloudflare Active'
                    : 'Enable Cloudflare DoH (1.1.1.1)'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await markCompleteAndClose();
                    setActiveTab('settings');
                  }}
                  className="rounded-full bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
                >
                  Network Settings
                </button>
              </div>
            </div>
          )}

          {step.id === 'watch-together' && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--bg-stage)] p-3.5">
              <span className="flex-1 text-xs text-[var(--text-secondary)]">
                Try creating a P2P or local Wi-Fi party anytime from the sidebar.
              </span>
              <button
                type="button"
                onClick={async () => {
                  await markCompleteAndClose();
                  setActiveTab('watch_together');
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--bg-control-hover)]"
              >
                <Users className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                Open Watch Together
              </button>
            </div>
          )}

          {step.tip && (
            <p className="rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-[11px] text-[var(--text-muted)]">
              Tip: {step.tip}
            </p>
          )}
        </div>

        {/* Footer Progress & Buttons */}
        <div className="flex items-center justify-between border-t border-white/[0.06] px-6 py-4">
          <div className="flex items-center gap-1.5">
            {GUIDE_SECTIONS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to ${s.title}`}
                onClick={() => setStepIdx(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIdx
                    ? 'w-5 bg-[var(--accent-brand)]'
                    : 'w-2 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={markCompleteAndClose}
              className="rounded-full px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-white"
            >
              Skip
            </button>

            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={markCompleteAndClose}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brand)] px-5 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Finish &amp; Start Watching
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setStepIdx((i) => Math.min(GUIDE_SECTIONS.length - 1, i + 1))
                }
                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-brand)] px-5 py-2 text-xs font-semibold text-[#14171C] hover:bg-[var(--accent-brand-hover)]"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
