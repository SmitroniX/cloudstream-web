export interface GuideSection {
  id: string;
  title: string;
  summary: string;
  items: Array<{ label: string; detail: string }>;
}

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'start',
    title: 'Getting Started',
    summary:
      'Everything needed to browse and stream comes bundled inside CloudStream Desktop.',
    items: [
      {
        label: 'No extra installs',
        detail:
          'Streaming, extension loading, and subtitle decoding are built in. You can optionally choose mpv or VLC in Settings > Player.',
      },
      {
        label: 'Home & recommendations',
        detail:
          'Switch active providers in the top bar. Home remembers your last selected provider and surfaces picks from your watch history.',
      },
      {
        label: 'Favorites & progress',
        detail:
          'Use the heart button on any poster or details page to save titles. Continue Watching stays synced across sessions.',
      },
    ],
  },
  {
    id: 'extensions',
    title: 'Extensions',
    summary:
      'Providers come from community repositories and .cs3 plugins.',
    items: [
      {
        label: 'Install a plugin',
        detail:
          'Open Extensions, pick a plugin from a repository or Suggested Repositories, and click Install. Home updates immediately without restarting.',
      },
      {
        label: 'Open cloudstreamrepo:// links',
        detail:
          'Register link handling in Settings > System so browser repository links open straight inside CloudStream Desktop.',
      },
      {
        label: 'Custom mirrors & settings',
        detail:
          'Click the gear icon on any installed plugin to override its domain URL or edit plugin preferences.',
      },
    ],
  },
  {
    id: 'isp-bypass',
    title: 'ISP Bypass & DNS',
    summary:
      'When an ISP blocks a provider domain, encrypted DNS or a mirror domain resolves the feed.',
    items: [
      {
        label: 'DNS over HTTPS (DoH)',
        detail:
          'Choose Cloudflare (1.1.1.1) or AdGuard DNS on the right to encrypt DNS lookups for both extension scraping and video playback.',
      },
      {
        label: 'Extension domain override',
        detail:
          'If a site moved mirrors, open Extensions, click the gear icon next to the plugin, and enter the active domain URL.',
      },
      {
        label: 'HTTP proxy',
        detail:
          'Enter a local HTTP proxy or VPN tunnel address in Settings > Network & DNS to route all traffic through it.',
      },
    ],
  },
  {
    id: 'watch-together',
    title: 'Watch Together & Cast',
    summary:
      'Watch in sync with friends or send playback to another device on the same network.',
    items: [
      {
        label: 'Internet P2P code',
        detail:
          'Open Watch Together, start an Internet P2P room, and share the CS-XXXXXX code. Guests join playback, chat, and reactions in sync.',
      },
      {
        label: 'Local Wi-Fi room',
        detail:
          'Pick Same Wi-Fi / LAN to host a direct WebSocket room on your local network with no external relay.',
      },
      {
        label: 'Cast To device',
        detail:
          'Click Cast To on any movie or episode page to generate a LAN stream link for Smart TVs, Chromecast apps, or VLC Mobile.',
      },
    ],
  },
  {
    id: 'shortcuts',
    title: 'Shortcuts',
    summary: 'Keyboard and mouse shortcuts inside the player and app.',
    items: [],
  },
];

export const KEYBOARD_SHORTCUTS = [
  { keys: 'Space', action: 'Play or pause' },
  { keys: 'Left / Right', action: 'Seek backward or forward' },
  { keys: 'Up / Down / Scroll', action: 'Adjust volume (saved automatically)' },
  { keys: 'M', action: 'Mute or unmute' },
  { keys: 'F / Double-click', action: 'Toggle fullscreen' },
  { keys: 'Esc', action: 'Close menu, exit fullscreen, or go back' },
  { keys: 'Ctrl + K', action: 'Focus global search' },
  { keys: 'Alt + Left / Mouse Back', action: 'Navigate back' },
];
