(() => {
  "use strict";

  const catalog = Array.isArray(window.CS_REPOS_CATALOG) ? window.CS_REPOS_CATALOG : [];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    query: "",
    status: "all",
    language: "all",
    sort: "recommended",
  };

  let openMenuEl = null;
  let toastTimer = null;

  function showToast(msg) {
    const el = $("#reposToast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2400);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(label || "Copied to clipboard");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initTheme() {
    const root = document.documentElement;
    const toggle = $("#themeToggle");
    const sun = $("#themeIconSun");
    const moon = $("#themeIconMoon");
    const label = $("#themeToggleLabel");
    const metaTheme = $("#metaThemeColor");

    function applyTheme(theme) {
      const next = theme === "dark" ? "dark" : "light";
      root.dataset.theme = next;
      if (toggle) toggle.setAttribute("aria-pressed", String(next === "dark"));
      if (sun) sun.hidden = next !== "dark";
      if (moon) moon.hidden = next === "dark";
      if (label) label.textContent = next === "dark" ? "Light" : "Dark";
      if (metaTheme) metaTheme.setAttribute("content", next === "dark" ? "#14171C" : "#F5B82E");
    }

    applyTheme(root.dataset.theme || "light");
    if (toggle) {
      toggle.addEventListener("click", () => {
        const next = root.dataset.theme === "dark" ? "light" : "dark";
        applyTheme(next);
        try {
          localStorage.setItem("cs_site_theme", next);
        } catch (_) {}
      });
    }
  }

  function initMobileNav() {
    const toggle = $("#navToggle");
    const menu = $("#mobileNav");
    if (!toggle || !menu) return;
    toggle.addEventListener("click", () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    });
    $$("a", menu).forEach((a) =>
      a.addEventListener("click", () => {
        menu.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
      })
    );
  }

  function populateStatsAndLanguages() {
    const totalRepos = catalog.length;
    const totalExts = catalog.reduce((sum, r) => sum + (r.extensionCount || 0), 0);
    const activeRepos = catalog.filter((r) => !r.archived).length;

    const elTotal = $("#statTotalRepos");
    const elActive = $("#statActiveRepos");
    const elExts = $("#statTotalExts");
    if (elTotal) elTotal.textContent = String(totalRepos);
    if (elActive) elActive.textContent = String(activeRepos);
    if (elExts) elExts.textContent = String(totalExts);

    const langCounts = {};
    for (const r of catalog) {
      const lang = r.language || "English / Multi";
      langCounts[lang] = (langCounts[lang] || 0) + 1;
    }

    const select = $("#langFilter");
    if (!select) return;
    const sortedLangs = Object.entries(langCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const [lang, count] of sortedLangs) {
      const opt = document.createElement("option");
      opt.value = lang;
      opt.textContent = `${lang} (${count})`;
      select.appendChild(opt);
    }
  }

  function filterAndSort() {
    const q = state.query.trim().toLowerCase();
    const filtered = catalog.filter((repo) => {
      if (state.status !== "all" && repo.status !== state.status) {
        return false;
      }
      if (state.language !== "all" && repo.language !== state.language) {
        return false;
      }
      if (!q) return true;
      const hay = [
        repo.name,
        repo.description,
        repo.shortcode,
        repo.language,
        repo.url,
        repo.rawUrl,
        ...(repo.badges || []),
        ...(repo.extensions || []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    const rank = { recommended: 0, active: 1, archived: 2 };
    filtered.sort((a, b) => {
      if (state.sort === "extensions") {
        return (b.extensionCount || 0) - (a.extensionCount || 0) || a.name.localeCompare(b.name);
      }
      if (state.sort === "name") {
        return a.name.localeCompare(b.name);
      }
      const rDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (rDiff !== 0) return rDiff;
      return (b.extensionCount || 0) - (a.extensionCount || 0) || a.name.localeCompare(b.name);
    });

    return filtered;
  }

  function badgeClass(label) {
    const l = label.toLowerCase();
    if (l === "official" || l === "default") return "cbadge cbadge-official";
    if (l === "popular" || l === "recommended") return "cbadge cbadge-popular";
    if (l === "archived") return "cbadge cbadge-archived";
    return "cbadge cbadge-working";
  }

  function render() {
    const grid = $("#catalogGrid");
    const countEl = $("#reposResultCount");
    const clearBtn = $("#searchClearBtn");
    if (!grid) return;

    if (clearBtn) clearBtn.hidden = !state.query;

    const list = filterAndSort();
    const extSum = list.reduce((sum, r) => sum + (r.extensionCount || 0), 0);
    if (countEl) {
      countEl.textContent = `Showing ${list.length} of ${catalog.length} repositories · ${extSum} extensions`;
    }

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="repos-empty">
          <h3>No matching repositories</h3>
          <p>Try clearing the search query or switching the status/language filter.</p>
          <button type="button" class="btn-act" id="resetFiltersBtn">Reset Filters</button>
        </div>
      `;
      const resetBtn = $("#resetFiltersBtn", grid);
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          state.query = "";
          state.status = "all";
          state.language = "all";
          $("#repoSearchInput").value = "";
          $("#langFilter").value = "all";
          $$(".status-pill").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.status === "all")));
          render();
        });
      }
      return;
    }

    const q = state.query.trim().toLowerCase();

    grid.innerHTML = list
      .map((repo, idx) => {
        const badgesHtml = (repo.badges || [])
          .map((b) => `<span class="${badgeClass(b)}">${escapeHtml(b)}</span>`)
          .join("");
        const langBadge = `<span class="cbadge cbadge-lang">${escapeHtml(repo.language)}</span>`;
        const codeBtn = repo.shortcode
          ? `<button type="button" class="catalog-code-btn" data-copy="${escapeHtml(repo.shortcode)}" data-label="Copied shortcode: ${escapeHtml(repo.shortcode)}" title="Copy shortcode">#${escapeHtml(repo.shortcode)}</button>`
          : "";

        const exts = repo.extensions || [];
        const hasExtMatch = q && exts.some((e) => e.toLowerCase().includes(q));
        const extTagsHtml = exts
          .map((e) => {
            const match = q && e.toLowerCase().includes(q);
            return `<span class="ext-tag${match ? " is-match" : ""}">${escapeHtml(e)}</span>`;
          })
          .join("");

        const menuId = `more-menu-${idx}`;
        const hostLabel = repo.rawUrl.includes("github")
          ? "Open on GitHub"
          : repo.rawUrl.includes("codeberg")
          ? "Open on Codeberg"
          : repo.rawUrl.includes("gitlab")
          ? "Open on GitLab"
          : "Open Source Link";

        return `
          <article class="catalog-card${repo.archived ? " is-archived" : ""}">
            <div>
              <div class="catalog-card-top">
                <div class="catalog-badges">${badgesHtml}${langBadge}</div>
                ${codeBtn}
              </div>
              <h2>${escapeHtml(repo.name)}</h2>
              <p class="catalog-desc">${escapeHtml(repo.description || "Community CloudStream extension repository.")}</p>
              ${
                exts.length > 0
                  ? `<details class="ext-details"${hasExtMatch ? " open" : ""}>
                      <summary>
                        <span class="ext-chevron" aria-hidden="true">&#9654;</span>
                        <span>Included extensions (${exts.length})</span>
                      </summary>
                      <div class="ext-tags">${extTagsHtml}</div>
                    </details>`
                  : ""
              }
            </div>

            <div class="catalog-actions">
              <a class="btn-install" href="${escapeHtml(repo.url)}" title="Open directly in CloudStream Desktop">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4 19h16"/>
                </svg>
                <span>Direct Install</span>
              </a>

              <button type="button" class="btn-act" data-copy="${escapeHtml(repo.url)}" data-label="Copied deep link: ${escapeHtml(repo.name)}">
                Copy Link
              </button>

              <div class="more-menu-wrap">
                <button type="button" class="btn-act" data-menu-toggle="${menuId}" aria-expanded="false" aria-controls="${menuId}">
                  More &#9662;
                </button>
                <div class="more-menu" id="${menuId}" hidden>
                  <button type="button" data-copy="${escapeHtml(repo.rawUrl)}" data-label="Copied raw repo.json URL">
                    <span>Copy Raw JSON URL</span>
                  </button>
                  ${
                    repo.shortcode
                      ? `<button type="button" data-copy="${escapeHtml(repo.shortcode)}" data-label="Copied shortcode: ${escapeHtml(repo.shortcode)}">
                          <span>Copy Shortcode</span>
                          <code>${escapeHtml(repo.shortcode)}</code>
                        </button>`
                      : ""
                  }
                  <a href="${escapeHtml(repo.rawUrl)}" target="_blank" rel="noopener noreferrer">
                    <span>View Raw JSON</span>
                    <span aria-hidden="true">&#8599;</span>
                  </a>
                  <a href="${escapeHtml(repo.hostUrl || repo.rawUrl)}" target="_blank" rel="noopener noreferrer">
                    <span>${hostLabel}</span>
                    <span aria-hidden="true">&#8599;</span>
                  </a>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function closeOpenMenu() {
    if (!openMenuEl) return;
    openMenuEl.hidden = true;
    const trigger = $(`[data-menu-toggle="${openMenuEl.id}"]`);
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    openMenuEl = null;
  }

  function bindEvents() {
    const searchInput = $("#repoSearchInput");
    const clearBtn = $("#searchClearBtn");
    const langSelect = $("#langFilter");
    const sortSelect = $("#sortFilter");

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.query = searchInput.value;
        render();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.query = "";
        if (searchInput) {
          searchInput.value = "";
          searchInput.focus();
        }
        render();
      });
    }

    if (langSelect) {
      langSelect.addEventListener("change", () => {
        state.language = langSelect.value;
        render();
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", () => {
        state.sort = sortSelect.value;
        render();
      });
    }

    $$(".status-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.status = pill.dataset.status || "all";
        $$(".status-pill").forEach((b) =>
          b.setAttribute("aria-pressed", String(b === pill))
        );
        render();
      });
    });

    document.addEventListener("click", (e) => {
      const copyBtn = e.target.closest("[data-copy]");
      if (copyBtn) {
        copyText(copyBtn.dataset.copy, copyBtn.dataset.label);
        closeOpenMenu();
        return;
      }

      const menuBtn = e.target.closest("[data-menu-toggle]");
      if (menuBtn) {
        e.stopPropagation();
        const target = $(`#${menuBtn.dataset.menuToggle}`);
        if (!target) return;
        const wasHidden = target.hidden;
        closeOpenMenu();
        if (wasHidden) {
          target.hidden = false;
          menuBtn.setAttribute("aria-expanded", "true");
          openMenuEl = target;
        }
        return;
      }

      if (!e.target.closest(".more-menu")) {
        closeOpenMenu();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeOpenMenu();
    });
  }

  initTheme();
  initMobileNav();
  populateStatsAndLanguages();
  bindEvents();
  render();
})();
