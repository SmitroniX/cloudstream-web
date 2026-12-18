import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { DnsProvider, ThemeName } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

export const GUIDE_REPLAY_EVENT = 'cs-open-onboarding-guide';
const ONBOARDING_DONE_KEY = 'cs_onboarding_done';

const TOTAL_STEPS = 3;

const THEME_OPTIONS: Array<{ id: ThemeName; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const DNS_OPTIONS: Array<{ id: DnsProvider; label: string; hint: string }> = [
  { id: 'system', label: 'System DNS', hint: 'Default OS network resolver' },
  {
    id: 'cloudflare',
    label: 'Cloudflare 1.1.1.1',
    hint: 'Encrypted DoH — helps bypass ISP domain blocks',
  },
  {
    id: 'adguard',
    label: 'AdGuard DNS',
    hint: 'Encrypted DoH with ad and tracker filtering',
  },
];

export function OnboardingGuideModal() {
  const {
    settings,
    settingsLoaded,
    updateSettings,
    setThemeMode,
    setActiveTab,
    notify,
  } = useApp();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [busyDns, setBusyDns] = useState(false);
  const checkedOnceRef = useRef(false);

  useEffect(() => {
    if (!settingsLoaded || checkedOnceRef.current) return;
    checkedOnceRef.current = true;

    let doneLocal = false;
    try {
      doneLocal = localStorage.getItem(ONBOARDING_DONE_KEY) === '1';
    } catch {
      doneLocal = false;
    }

    if (settings.hasCompletedOnboarding || doneLocal) {
      try {
        localStorage.setItem(ONBOARDING_DONE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return;
    }

    setOpen(true);
  }, [settingsLoaded, settings.hasCompletedOnboarding]);

  useEffect(() => {
    const onReplay = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(GUIDE_REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(GUIDE_REPLAY_EVENT, onReplay);
  }, []);

  const closeAndFinish = async () => {
    try {
      localStorage.setItem(ONBOARDING_DONE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setOpen(false);
    try {
      await updateSettings({ ...settings, hasCompletedOnboarding: true });
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndFinish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  const handleSelectDns = async (dns: DnsProvider) => {
    if (busyDns || settings.dnsProvider === dns) return;
    setBusyDns(true);
    try {
      await updateSettings({ ...settings, dnsProvider: dns });
      notify('DNS setting updated', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBusyDns(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick setup"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="flex w-full max-w-md flex-col rounded-2xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-white">Quick Setup</h2>
            <span className="text-xs text-[var(--text-muted)]">
              {step + 1} / {TOTAL_STEPS}
            </span>
          </div>
          <button
            type="button"
            onClick={closeAndFinish}
            aria-label="Close setup"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-4">
          {step === 0 && (
            <>
              <div>
                <h3 className="text-sm font-medium text-white">Choose appearance</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  System follows your OS theme automatically. You can change this anytime.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-[var(--bg-stage)] p-1">
                {THEME_OPTIONS.map((opt) => {
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setThemeMode(opt.id)}
                      className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--pill-active-bg)] text-[var(--pill-active-text)]'
                          : 'text-[var(--text-secondary)] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <h3 className="text-sm font-medium text-white">ISP bypass &amp; DNS</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  If streaming sites are blocked by your ISP, choose encrypted DNS over HTTPS.
                </p>
              </div>
              <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-stage)]">
                {DNS_OPTIONS.map((opt) => {
                  const active = settings.dnsProvider === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busyDns}
                      onClick={() => handleSelectDns(opt.id)}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white">{opt.label}</p>
                        <p className="text-[11px] text-[var(--text-secondary)]">{opt.hint}</p>
                      </div>
                      {active && (
                        <Check className="h-4 w-4 shrink-0 text-[var(--text-primary)]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <h3 className="text-sm font-medium text-white">Install extensions</h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  A starter repository is already configured. Open Extensions to install providers, or paste any{' '}
                  <code className="text-[var(--text-primary)]">cloudstreamrepo://</code> link — feeds load right away without restarting.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await closeAndFinish();
                  setActiveTab('extensions');
                }}
                className="w-full rounded-xl border border-white/10 bg-[var(--bg-stage)] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control)]"
              >
                Open Extensions
              </button>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={closeAndFinish}
            className="text-xs text-[var(--text-secondary)] hover:text-white"
          >
            Skip
          </button>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-control)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}

            {step < TOTAL_STEPS - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--pill-active-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={closeAndFinish}
                className="rounded-lg bg-[var(--pill-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--pill-active-text)] transition-opacity hover:opacity-90"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
