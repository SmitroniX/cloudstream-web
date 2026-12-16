export interface GuideSection {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  bullets: Array<{ heading: string; detail: string }>;
  tip?: string;
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'welcome',
    badge: 'Step 1 of 5',
    title: 'Welcome to CloudStream Desktop',
    subtitle:
      'Everything you need to stream movies, series, anime, Asian dramas, and cartoons on Windows & Linux is already bundled inside the app.',
    bullets: [
      {
        heading: 'Zero Manual Setup',
        detail:
          'CloudStream Desktop bundles its own self-contained Java 21 runtime, Rust HLS/Range proxy, and built-in theater video player — no external player or Java install is required.',
      },
      {
        heading: 'Built-In Theater Player & External Handoff',
        detail:
          'Streams play inside the app using hls.js with volume memory, subtitle styling, 10s cursor-idle HUD, and one-click mpv/VLC handoff whenever you prefer.',
      },
      {
        heading: 'CloudStream Extension Compatibility',
        detail:
          'Runs real CloudStream .cs3 plugins, repo.json manifests, and cloudstreamrepo:// deep links natively across your desktop.',
      },
    ],
    tip: 'Your library, favorites, watch history, and settings stay safely inside your local app data folder across app updates.',
  },
  {
    id: 'extensions',
    badge: 'Step 2 of 5',
    title: 'Installing Repositories & Extensions',
    subtitle:
      'Content providers come from repositories and .cs3 plugins. On first launch, the community Raghav repo is already pre-added for you.',
    bullets: [
      {
        heading: '1. Open Extensions in the Sidebar',
        detail:
          'Click any repository in Suggested Repositories (or paste a cloudstreamrepo:// / https:// repo URL) to preview and add its extension catalog.',
      },
      {
        heading: '2. Click Install — Loads Immediately',
        detail:
          'Newly installed or local .cs3 plugins load live into the runtime without restarting and automatically refresh your Home feed.',
      },
      {
        heading: '3. Switch Active Provider Anytime',
        detail:
          'Use the provider dropdown in the top bar (top-left beside Search) to switch sources or search across all installed providers at once (Ctrl+K).',
      },
    ],
    tip: 'If a provider plugin has custom mirror URLs or preferences, click the gear icon beside it under Installed Extensions.',
  },
  {
    id: 'isp-bypass',
    badge: 'Step 3 of 5',
    title: 'Bypassing ISP Blocks (DNS over HTTPS & Mirrors)',
    subtitle:
      'Many ISPs block streaming domains at the DNS level, causing empty feeds or connection timeouts. CloudStream Desktop includes 3 built-in ways around blocks.',
    bullets: [
      {
        heading: 'Method A: Encrypted DNS over HTTPS (Recommended)',
        detail:
          'Enable Cloudflare (1.1.1.1) or AdGuard DNS in Settings → Network & DNS (or via the quick-enable button below). Both the Rust proxy and JVM runtime route DNS queries over HTTPS automatically.',
      },
      {
        heading: 'Method B: Per-Extension Custom Mirror Domain',
        detail:
          'Open Extensions → click the Gear icon next to an installed plugin → update its mainUrl to an active mirror domain and hit Save & Apply.',
      },
      {
        heading: 'Method C: HTTP / SOCKS5 Proxy & User-Agent',
        detail:
          'If you run a local VPN/proxy (e.g. WARP, Tor, or HTTP proxy at http://127.0.0.1:7890), enter it in Settings → Network & DNS so all scraping and video segments tunnel through it.',
      },
    ],
    tip: 'After changing DNS or Proxy settings, the extension runtime restarts cleanly in the background — just refresh Home.',
  },
  {
    id: 'watch-together',
    badge: 'Step 4 of 5',
    title: 'Watch Together & Wireless Casting',
    subtitle:
      'Watch movies or episodes synchronized frame-for-frame with friends, or beam any stream to a Smart TV or mobile player on the same Wi-Fi.',
    bullets: [
      {
        heading: 'Internet P2P Watch Party (Short Room Code)',
        detail:
          'Go to Watch Together → Start Watch Party (Internet P2P) and share the CS-XXXXXX room code. Friends paste that code to join playback, live chat, and emoji reactions.',
      },
      {
        heading: 'Local Wi-Fi / LAN WebSocket Party',
        detail:
          'Pick Same Wi-Fi / LAN to host a direct Rust WebSocket room with near-zero latency and no external signaling servers required once joined.',
      },
      {
        heading: 'Cast To Any Device on Wi-Fi',
        detail:
          'On any movie or series Details page, click Cast To to generate a LAN stream URL (with headers/Referer proxied automatically) for Smart TVs, Chromecast apps, or VLC Mobile.',
      },
    ],
  },
  {
    id: 'shortcuts',
    badge: 'Step 5 of 5',
    title: 'Shortcuts, Subtitles & Backups',
    subtitle:
      'Master keyboard controls, custom subtitle styling, and portable backups to get the fastest desktop experience.',
    bullets: [
      {
        heading: 'Player & Navigation Shortcuts',
        detail:
          'Space = Play/Pause · ←/→ = Seek · ↑/↓ or Mouse Wheel = Volume · M = Mute · F = Fullscreen · Esc = Exit/Close · Ctrl+K = Search · Alt+← = Back.',
      },
      {
        heading: 'Custom Subtitle Appearance & Sync',
        detail:
          'Adjust font size, family, text color, background opacity, edge shadows, and millisecond delay in Settings → Subtitles or inside the Player HUD.',
      },
      {
        heading: 'One-File JSON Backups',
        detail:
          'Open Settings → Backup & Reset to export or restore your repositories, favorites, watch history, and preferences anytime.',
      },
    ],
  },
];

export const KEYBOARD_SHORTCUTS = [
  { keys: 'Space', action: 'Play / Pause video' },
  { keys: '← / →', action: 'Rewind / Forward by seek step (10s default)' },
  { keys: '↑ / ↓ / Scroll', action: 'Adjust & remember volume' },
  { keys: 'M', action: 'Mute / Unmute audio' },
  { keys: 'F / Double-Click', action: 'Toggle fullscreen theater mode' },
  { keys: 'Esc', action: 'Close player drawer / exit fullscreen / Go back' },
  { keys: 'Ctrl + K', action: 'Jump to global Search bar' },
  { keys: 'Alt + ← / Mouse Back', action: 'Navigate back to previous screen' },
];
