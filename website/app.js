(() => {
  "use strict";

  const REPO_OWNER = "hehewhy321-afk";
  const REPO_NAME = "cloudstream-desktop";
  const API_REPO = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`;
  const API_RELEASES = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=10`;
  const CACHE_KEY = "cs_desktop_site_gh_v1";
  const CACHE_TTL_MS = 5 * 60 * 1000;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function detectOS() {
    const uaDataPlatform = navigator.userAgentData && navigator.userAgentData.platform
      ? navigator.userAgentData.platform
      : "";
    const raw = `${uaDataPlatform} ${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
    if (raw.includes("win")) return "windows";
    if (raw.includes("linux") || raw.includes("x11")) return "linux";
    return "other";
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1)} MB`;
    const kb = bytes / 1024;
    return `${Math.round(kb)} KB`;
  }

  function formatCount(n) {
    if (!Number.isFinite(n)) return "\u2014";
    return n.toLocaleString("en-US");
  }

  function formatDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  /* 1. Light / Dark Theme Toggle */
  function initTheme() {
    const root = document.documentElement;
    const toggle = $("#themeToggle");
    const sun = $("#themeIconSun");
    const moon = $("#themeIconMoon");
    const label = $("#themeToggleLabel");
    const metaTheme = $("#metaThemeColor");

    function applyTheme(theme) {
      const normalized = theme === "dark" ? "dark" : "light";
      root.dataset.theme = normalized;
      if (toggle) toggle.setAttribute("aria-pressed", String(normalized === "dark"));
      if (sun) sun.hidden = normalized !== "dark";
      if (moon) moon.hidden = normalized === "dark";
      if (label) label.textContent = normalized === "dark" ? "Light" : "Dark";
      if (metaTheme) {
        metaTheme.setAttribute("content", normalized === "dark" ? "#14171C" : "#F5B82E");
      }
    }

    applyTheme(root.dataset.theme || "light");

    if (toggle) {
      toggle.addEventListener("click", () => {
        const next = root.dataset.theme === "dark" ? "light" : "dark";
        applyTheme(next);
        try {
          localStorage.setItem("cs_site_theme", next);
        } catch (_) {
          /* ignore storage restrictions */
        }
      });
    }
  }

  /* 2. Fixed Top Navigation & Scroll Progress */
  function initNav() {
    const nav = $("#nav");
    const hero = $("#home");
    const bar = $("#readlineBar");
    const navToggle = $("#navToggle");
    const mobileNav = $("#mobileNav");

    function updateScroll() {
      const y = window.scrollY || window.pageYOffset || 0;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (y / docHeight) * 100)) : 0;
      if (bar) bar.style.width = `${pct.toFixed(2)}%`;

      if (nav && hero) {
        const threshold = Math.max(80, hero.offsetHeight - 90);
        nav.classList.toggle("solid", y >= threshold);
      }
    }

    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("resize", updateScroll, { passive: true });
    updateScroll();

    if (navToggle && mobileNav) {
      const closeMenu = () => {
        mobileNav.hidden = true;
        navToggle.setAttribute("aria-expanded", "false");
      };

      navToggle.addEventListener("click", () => {
        const nextOpen = mobileNav.hidden;
        mobileNav.hidden = !nextOpen;
        navToggle.setAttribute("aria-expanded", String(nextOpen));
      });

      $$("a", mobileNav).forEach((link) => {
        link.addEventListener("click", closeMenu);
      });

      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !mobileNav.hidden) {
          closeMenu();
          navToggle.focus();
        }
      });
    }

    const sectionLinks = $$(".nav-links a[href^='#']");
    const sections = sectionLinks
      .map((a) => $(a.getAttribute("href")))
      .filter(Boolean);

    if ("IntersectionObserver" in window && sections.length > 0) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const id = `#${entry.target.id}`;
            sectionLinks.forEach((link) => {
              if (link.getAttribute("href") === id) {
                link.setAttribute("aria-current", "true");
              } else {
                link.removeAttribute("aria-current");
              }
            });
          });
        },
        { rootMargin: "-35% 0px -55% 0px" }
      );

      sections.forEach((section) => observer.observe(section));
    }
  }

  /* 3. Installation Guide Tabs */
  function initTabs() {
    const tabs = $$('[role="tab"]');
    const panels = $$('[role="tabpanel"]');
    if (tabs.length === 0) return;

    function activateTab(tab, moveFocus = false) {
      const targetId = tab.getAttribute("aria-controls");
      tabs.forEach((btn) => {
        btn.setAttribute("aria-selected", String(btn === tab));
      });
      panels.forEach((panel) => {
        panel.hidden = panel.id !== targetId;
      });
      if (moveFocus) tab.focus();
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activateTab(tab, false));
      tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          activateTab(tabs[(index + 1) % tabs.length], true);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          activateTab(tabs[(index - 1 + tabs.length) % tabs.length], true);
        } else if (event.key === "Home") {
          event.preventDefault();
          activateTab(tabs[0], true);
        } else if (event.key === "End") {
          event.preventDefault();
          activateTab(tabs[tabs.length - 1], true);
        }
      });
    });
  }

  /* 4. Copy to Clipboard Buttons */
  function initCopyButtons() {
    $$(".copy-btn[data-copy]").forEach((btn) => {
      const originalText = btn.textContent;
      let timerId = null;

      btn.addEventListener("click", async () => {
        const text = btn.getAttribute("data-copy") || "";
        if (!text) return;

        let copied = false;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          try {
            await navigator.clipboard.writeText(text);
            copied = true;
          } catch (_) {
            copied = false;
          }
        }

        if (!copied) {
          const area = document.createElement("textarea");
          area.value = text;
          area.setAttribute("readonly", "");
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          try {
            copied = document.execCommand("copy");
          } catch (_) {
            copied = false;
          }
          document.body.removeChild(area);
        }

        if (timerId) window.clearTimeout(timerId);
        btn.textContent = copied ? "Copied!" : "Copy failed";
        timerId = window.setTimeout(() => {
          btn.textContent = originalText;
        }, 1800);
      });
    });
  }

  /* 5. Safe Release Notes Renderer (No raw HTML injection) */
  function appendInlineMarkdown(parent, text) {
    const tokenPattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const token = match[0];
      if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      }
      lastIndex = tokenPattern.lastIndex;
    }

    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function renderReleaseNotes(container, markdown, releaseUrl) {
    if (!container || !markdown || !markdown.trim()) return;

    const fragment = document.createDocumentFragment();
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    let currentList = null;

    const flushList = () => {
      if (currentList) {
        fragment.appendChild(currentList);
        currentList = null;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }

      if (line.startsWith("### ") || line.startsWith("## ")) {
        flushList();
        const heading = document.createElement("h3");
        appendInlineMarkdown(heading, line.replace(/^#{2,3}\s+/, ""));
        fragment.appendChild(heading);
      } else if (line.startsWith("- ") || line.startsWith("* ")) {
        if (!currentList) {
          currentList = document.createElement("ul");
        }
        const li = document.createElement("li");
        appendInlineMarkdown(li, line.slice(2));
        currentList.appendChild(li);
      } else {
        flushList();
        const p = document.createElement("p");
        appendInlineMarkdown(p, line);
        fragment.appendChild(p);
      }
    }

    flushList();

    if (releaseUrl) {
      const footerP = document.createElement("p");
      const link = document.createElement("a");
      link.href = releaseUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.style.textDecoration = "underline";
      link.textContent = "View full release notes on GitHub";
      footerP.appendChild(link);
      fragment.appendChild(footerP);
    }

    container.replaceChildren(fragment);
  }

  /* 6. Asset Classifier */
  function matchAssets(assets) {
    if (!Array.isArray(assets)) return {};
    const find = (predicate) => assets.find((a) => a && typeof a.name === "string" && predicate(a.name.toLowerCase()));

    return {
      "win-setup": find((n) => n.endsWith("-setup.exe") || (n.includes("setup") && n.endsWith(".exe"))),
      "win-portable": find((n) => n.includes("windows") && n.endsWith(".exe") && !n.includes("setup")),
      "win-msi": find((n) => n.endsWith(".msi")),
      "linux-appimage": find((n) => n.endsWith(".appimage")),
      "linux-deb": find((n) => n.endsWith(".deb")),
      sha: find((n) => n.includes("sha256")),
    };
  }

  /* 7. OS-Aware Highlight & Live GitHub Hydration */
  function applyOSDefaults(os, matchedAssets) {
    const heroBtn = $("#heroPrimaryDownload");
    const heroLabel = $("#heroDownloadLabel");

    if (os === "windows") {
      if (heroLabel) heroLabel.textContent = "Download for Windows";
      const winSetup = matchedAssets && matchedAssets["win-setup"];
      if (heroBtn && winSetup && winSetup.browser_download_url) {
        heroBtn.href = winSetup.browser_download_url;
      }
      const card = $('.dl-card[data-asset-kind="win-setup"]');
      if (card) card.classList.add("recommended");
    } else if (os === "linux") {
      if (heroLabel) heroLabel.textContent = "Download for Linux";
      const appImage = matchedAssets && matchedAssets["linux-appimage"];
      if (heroBtn && appImage && appImage.browser_download_url) {
        heroBtn.href = appImage.browser_download_url;
      }
      const card = $('.dl-card[data-asset-kind="linux-appimage"]');
      if (card) card.classList.add("recommended");
    }
  }

  function applyGitHubData(repo, releases, os) {
    if (repo && typeof repo.stargazers_count === "number") {
      const stars = formatCount(repo.stargazers_count);
      const navStar = $("#navStarCount");
      const statStars = $("#statStars");
      if (navStar) navStar.textContent = stars;
      if (statStars) statStars.textContent = stars;
    }

    if (repo && repo.license && repo.license.spdx_id && repo.license.spdx_id !== "NOASSERTION") {
      const statLicense = $("#statLicense");
      if (statLicense) statLicense.textContent = repo.license.spdx_id;
    }

    if (!Array.isArray(releases) || releases.length === 0) {
      applyOSDefaults(os, null);
      return;
    }

    const totalDownloads = releases.reduce((sum, rel) => {
      const assets = Array.isArray(rel && rel.assets) ? rel.assets : [];
      return sum + assets.reduce((acc, asset) => acc + (asset.download_count || 0), 0);
    }, 0);

    const latest = releases.find((r) => r && !r.draft) || releases[0];
    if (!latest) {
      applyOSDefaults(os, null);
      return;
    }

    const tag = latest.tag_name || "v0.2.4";
    const statDownloads = $("#statDownloads");
    const statVersion = $("#statVersion");
    const heroBadge = $("#heroVersionBadge");
    const frameLabel = $("#frameReleaseLabel");
    const dlTag = $("#dlReleaseTag");
    const dlDate = $("#dlReleaseDate");
    const dlTotal = $("#dlReleaseDownloads");
    const dlAll = $("#dlAllReleasesLink");
    const dlSha = $("#dlShaLink");
    const changelogVer = $("#changelogVersion");

    if (statDownloads && totalDownloads > 0) statDownloads.textContent = formatCount(totalDownloads);
    if (statVersion) statVersion.textContent = tag;
    if (heroBadge) heroBadge.textContent = tag;
    if (frameLabel) frameLabel.textContent = tag;
    if (dlTag) dlTag.textContent = tag;
    if (dlDate && latest.published_at) dlDate.textContent = formatDate(latest.published_at);
    if (changelogVer) changelogVer.textContent = tag;
    if (dlAll && latest.html_url) dlAll.href = latest.html_url;

    const latestAssets = Array.isArray(latest.assets) ? latest.assets : [];
    const latestDownloads = latestAssets.reduce((sum, a) => sum + (a.download_count || 0), 0);
    if (dlTotal && latestDownloads > 0) {
      dlTotal.textContent = `${formatCount(latestDownloads)} downloads`;
    }

    const matched = matchAssets(latestAssets);
    if (dlSha && matched.sha && matched.sha.browser_download_url) {
      dlSha.href = matched.sha.browser_download_url;
    }

    Object.entries(matched).forEach(([kind, asset]) => {
      if (!asset || kind === "sha") return;
      const card = $(`.dl-card[data-asset-kind="${kind}"]`);
      if (!card) return;

      const nameEl = $('[data-field="name"]', card);
      const sizeEl = $('[data-field="size"]', card);
      const dlEl = $('[data-field="downloads"]', card);
      const urlEl = $('[data-field="url"]', card);

      if (nameEl && asset.name) nameEl.textContent = asset.name;
      if (sizeEl && asset.size) sizeEl.textContent = formatBytes(asset.size);
      if (dlEl && typeof asset.download_count === "number") {
        const count = asset.download_count;
        dlEl.textContent = `${formatCount(count)} ${count === 1 ? "download" : "downloads"}`;
      }
      if (urlEl && asset.browser_download_url) {
        urlEl.href = asset.browser_download_url;
      }
    });

    const changelogBody = $("#changelogBody");
    if (changelogBody && latest.body) {
      renderReleaseNotes(changelogBody, latest.body, latest.html_url);
    }

    applyOSDefaults(os, matched);
  }

  async function fetchGitHubLive(os) {
    try {
      const cachedRaw = sessionStorage.getItem(CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
          applyGitHubData(cached.repo, cached.releases, os);
          return;
        }
      }
    } catch (_) {
      /* ignore sessionStorage errors */
    }

    const headers = { Accept: "application/vnd.github+json" };
    const [repoRes, relRes] = await Promise.allSettled([
      fetch(API_REPO, { headers }),
      fetch(API_RELEASES, { headers }),
    ]);

    let repoData = null;
    let releasesData = null;

    if (repoRes.status === "fulfilled" && repoRes.value.ok) {
      try {
        repoData = await repoRes.value.json();
      } catch (_) {
        repoData = null;
      }
    }

    if (relRes.status === "fulfilled" && relRes.value.ok) {
      try {
        releasesData = await relRes.value.json();
      } catch (_) {
        releasesData = null;
      }
    }

    if (repoData || releasesData) {
      applyGitHubData(repoData, releasesData, os);
      try {
        sessionStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ ts: Date.now(), repo: repoData, releases: releasesData })
        );
      } catch (_) {
        /* ignore sessionStorage quota errors */
      }
    } else {
      applyOSDefaults(os, null);
    }
  }

  function boot() {
    const os = detectOS();
    initTheme();
    initNav();
    initTabs();
    initCopyButtons();
    applyOSDefaults(os, null);
    fetchGitHubLive(os);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
