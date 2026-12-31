/* Opportunity Lens Frontend Application
 * Built & Created by Debnil Pal
 * Safe DOM escaping, PWA install, Native Web Push, Live Scraping, Gemini AI UX
 */
(function () {
  'use strict';

  const STORAGE_PROFILE = 'ol_user_profile_v1';
  const STORAGE_SAVED = 'ol_saved_opps_v1';
  const STORAGE_SOUND = 'ol_notif_sound_v1';
  const STORAGE_PUSH_CATS = 'ol_push_cats_v1';
  const STORAGE_CUSTOM_CONTACTS = 'ol_custom_contacts_v1';

  const CATEGORY_META = {
    all: { label: 'All Opportunities', icon: 'fa-th-large' },
    scholarships: { label: 'Scholarships', icon: 'fa-graduation-cap' },
    fellowships: { label: 'Fellowships', icon: 'fa-flask' },
    internships: { label: 'Research Internships', icon: 'fa-microscope' },
    jobs: { label: 'Company Jobs', icon: 'fa-briefcase' },
    'higher-studies': { label: 'Higher Studies', icon: 'fa-university' },
    exams: { label: 'Exams & Alerts', icon: 'fa-file-text-o' },
    saved: { label: 'Saved', icon: 'fa-bookmark' },
  };

  // Fallback icon class for Font Awesome 4.7 compatibility
  function getCategoryIcon(cat) {
    const map = {
      scholarships: 'fa-graduation-cap',
      fellowships: 'fa-flask',
      internships: 'fa-laptop',
      jobs: 'fa-briefcase',
      'higher-studies': 'fa-university',
      exams: 'fa-pencil-square-o',
      saved: 'fa-bookmark',
    };
    return map[cat] || 'fa-star';
  }

  let state = {
    opportunities: [],
    counts: {},
    activeCategory: 'all',
    activeRegion: 'all',
    searchQuery: '',
    aiMatchMap: {},
    sortByMatch: false,
    savedIds: new Set(readJson(STORAGE_SAVED, [])),
    profile: readJson(STORAGE_PROFILE, {
      name: '',
      educationLevel: '',
      major: '',
      yearOrExperience: '',
      gpa: '',
      country: 'India',
      preferredRegions: ['India', 'International'],
      skills: [],
      interests: [],
      categories: ['scholarships', 'fellowships', 'internships', 'jobs', 'higher-studies', 'exams'],
      goals: '',
    }),
    currentModalOpp: null,
    deferredInstallPrompt: null,
    lastKnownNotifCount: 0,
    aiConfigured: false,
    soundEnabled: readJson(STORAGE_SOUND, true),
    indiaFilter: 'all',
    asiaFilter: 'all',
    contacts: [],
    customContacts: readJson(STORAGE_CUSTOM_CONTACTS, []),
    currentColdContact: null,
    currentColdPurpose: 'internship',
  };

  // --- SAFE UTILITIES ---
  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore quota errors
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    try {
      const u = new URL(url, window.location.origin);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '#';
    } catch {
      return '#';
    }
  }

  /**
   * Convert simple safe Markdown (headings + bullets + bold) to escaped HTML.
   */
  function renderSafeMarkdown(md) {
    const escaped = escapeHtml(md || '');
    const lines = escaped.split(/\r?\n/);
    let html = '';
    let inList = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        continue;
      }
      if (line.startsWith('### ')) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        html += `<h3>${formatInline(line.slice(4))}</h3>`;
      } else if (line.startsWith('## ')) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        html += `<h3>${formatInline(line.slice(3))}</h3>`;
      } else if (/^[-*]\s+/.test(line)) {
        if (!inList) {
          html += '<ul>';
          inList = true;
        }
        html += `<li>${formatInline(line.replace(/^[-*]\s+/, ''))}</li>`;
      } else if (/^\d+\.\s+/.test(line)) {
        if (!inList) {
          html += '<ul>';
          inList = true;
        }
        html += `<li>${formatInline(line.replace(/^\d+\.\s+/, ''))}</li>`;
      } else {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        html += `<p>${formatInline(line)}</p>`;
      }
    }
    if (inList) html += '</ul>';
    return html;
  }

  function formatInline(text) {
    return text
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function toast(message, duration = 4200) {
    let wrap = document.getElementById('olToastContainer');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'olToastContainer';
      wrap.className = 'ol-toast-container';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = 'ol-toast';
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.3s';
      setTimeout(() => el.remove(), 320);
    }, duration);
  }

  function playAlertChime() {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch {
      // autoplay policies may block sound before interaction
    }
  }

  function timeAgo(iso) {
    if (!iso) return '';
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  function getDeadlineUrgency(deadline) {
    if (!deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return { urgent: false, label: '' };
    const days = Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (days >= 0 && days <= 30) {
      return { urgent: true, label: `${days}d left` };
    }
    return { urgent: false, label: '' };
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  // --- SERVICE WORKER & PWA INSTALL ---
  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      return reg;
    } catch {
      return null;
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    document.querySelectorAll('[data-action="install-pwa"]').forEach((btn) => {
      btn.style.display = 'inline-flex';
    });
  });

  async function triggerInstallApp() {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const { outcome } = await state.deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        toast('Opportunity Lens installed on your device!');
      }
      state.deferredInstallPrompt = null;
    } else {
      toast('To install: Open browser menu → "Install app" or "Add to Home Screen" (works on Chrome, Edge, Android & iOS Safari).', 6000);
    }
  }

  // --- API CALLS ---
  async function fetchHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      state.aiConfigured = Boolean(data.aiConfigured);
      const badge = document.getElementById('aiStatusBadge');
      if (badge) {
        badge.textContent = data.aiConfigured
          ? `Gemini AI Active (${data.aiModel})`
          : 'AI Fallback Ready (Add GEMINI_API_KEY in .env)';
      }
      const statTotal = document.getElementById('statTotalOpps');
      if (statTotal) statTotal.textContent = data.totalOpportunities || state.opportunities.length;
    } catch {
      // offline or static preview
    }
  }

  async function loadOpportunities() {
    const grid = document.getElementById('opportunitiesGrid');
    if (!grid) return;

    try {
      const res = await fetch('/api/opportunities');
      const data = await res.json();
      state.opportunities = Array.isArray(data.items) ? data.items : [];
      state.counts = data.counts || {};
      updateStatsUI(data.lastScrape);
      renderFilterCounts();
      renderOpportunities();
      renderIndiaSection();
      renderAsiaSection();
    } catch {
      grid.innerHTML = `<div class="col-12 text-center py-5"><p class="text-muted">Could not reach the backend server. Run <code>npm start</code> to enable live scraping, Gemini AI, and push alerts.</p></div>`;
    }
  }

  function updateStatsUI(lastScrape) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    set('statTotalOpps', state.opportunities.length);
    set('statScholarships', (state.counts.scholarships || 0) + (state.counts.fellowships || 0));
    set('statInternships', state.counts.internships || 0);
    set('statJobs', state.counts.jobs || 0);
    set('lastScrapeText', lastScrape ? `Last updated: ${timeAgo(lastScrape)}` : 'Auto-scraping scheduled');
  }

  function renderFilterCounts() {
    document.querySelectorAll('.filters_menu li[data-cat]').forEach((li) => {
      const cat = li.getAttribute('data-cat');
      const countEl = li.querySelector('.f-count');
      if (!countEl) return;
      if (cat === 'saved') {
        countEl.textContent = `(${state.savedIds.size})`;
      } else {
        countEl.textContent = `(${state.counts[cat] || 0})`;
      }
    });
  }

  function getFilteredOpportunities() {
    let list = [...state.opportunities];

    if (state.activeCategory === 'saved') {
      list = list.filter((o) => state.savedIds.has(o.id));
    } else if (state.activeCategory !== 'all') {
      list = list.filter((o) => o.category === state.activeCategory);
    }

    if (state.activeRegion !== 'all') {
      list = list.filter((o) => String(o.region).toLowerCase() === state.activeRegion.toLowerCase());
    }

    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      list = list.filter((o) => {
        const hay = [
          o.title,
          o.organization,
          o.location,
          o.qualifications,
          o.description,
          o.funding,
          (o.tags || []).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    if (state.sortByMatch && Object.keys(state.aiMatchMap).length > 0) {
      list.sort((a, b) => {
        const sa = state.aiMatchMap[a.id] ? state.aiMatchMap[a.id].score : 0;
        const sb = state.aiMatchMap[b.id] ? state.aiMatchMap[b.id].score : 0;
        return sb - sa;
      });
    }

    return list;
  }

  function renderOpportunities() {
    const grid = document.getElementById('opportunitiesGrid');
    if (!grid) return;

    const items = getFilteredOpportunities();
    const resultInfo = document.getElementById('olResultCount');
    if (resultInfo) {
      resultInfo.textContent = `Showing ${items.length} opportunity${items.length === 1 ? '' : 'ies'}`;
    }

    if (items.length === 0) {
      grid.innerHTML = `
        <div class="col-12 text-center py-5">
          <i class="fa fa-search fa-3x mb-3" style="color:#ffbe33;"></i>
          <h4>No matching opportunities found</h4>
          <p class="text-muted">Try clearing filters or click <strong>Live Scrape Now</strong> to fetch fresh listings.</p>
        </div>`;
      return;
    }

    grid.innerHTML = items
      .map((opp) => {
        const isSaved = state.savedIds.has(opp.id);
        const urgency = getDeadlineUrgency(opp.deadline);
        const match = state.aiMatchMap[opp.id];
        const catMeta = CATEGORY_META[opp.category] || { label: opp.category };
        const regionCls = String(opp.region).toLowerCase() === 'india' ? 'india' : '';

        return `
        <div class="col-sm-6 col-lg-4 mb-2">
          <article class="ol-card" data-opp-id="${escapeHtml(opp.id)}">
            <div class="ol-card-top">
              <div class="ol-card-badges">
                <span class="ol-cat-chip">
                  <i class="fa ${getCategoryIcon(opp.category)}" aria-hidden="true"></i>
                  ${escapeHtml(catMeta.label)}
                </span>
                <div>
                  ${match ? `<span class="ol-match-chip">${match.score}% Match</span>` : ''}
                  <span class="ol-region-chip ${regionCls}">${escapeHtml(opp.region || 'Global')}</span>
                </div>
              </div>
              <div class="ol-card-org">
                <i class="fa fa-building-o" aria-hidden="true"></i>
                <span>${escapeHtml(opp.organization)}</span>
              </div>
            </div>
            <div class="ol-card-body">
              <h5>${escapeHtml(opp.title)}</h5>
              <div class="ol-card-meta">
                <div>
                  <i class="fa fa-calendar" aria-hidden="true"></i>
                  <span class="${urgency.urgent ? 'ol-deadline-urgent' : ''}">
                    Last Date: ${escapeHtml(opp.deadlineLabel || opp.deadline || 'Rolling')}
                    ${urgency.label ? ` (${escapeHtml(urgency.label)})` : ''}
                  </span>
                </div>
                <div>
                  <i class="fa fa-map-marker" aria-hidden="true"></i>
                  <span>${escapeHtml(opp.location || opp.region)}</span>
                </div>
                <div>
                  <i class="fa fa-money" aria-hidden="true"></i>
                  <span>${escapeHtml(opp.funding || 'Verify on portal')}</span>
                </div>
              </div>
              <p class="ol-card-qual">${escapeHtml(opp.qualifications)}</p>
              ${match && match.reason ? `<div class="ol-match-reason"><i class="fa fa-magic"></i> ${escapeHtml(match.reason)}</div>` : ''}
              <div class="ol-card-footer">
                <a class="ol-apply-link" href="${safeUrl(opp.url)}" target="_blank" rel="noopener noreferrer">
                  Apply / Source <i class="fa fa-external-link"></i>
                </a>
                <div class="ol-card-actions">
                  <button type="button" class="ol-circle-btn" title="AI Summary & Bullet Points" data-action="ai-summarize" data-id="${escapeHtml(opp.id)}">
                    <i class="fa fa-magic" aria-hidden="true"></i>
                  </button>
                  <button type="button" class="ol-circle-btn ghost ${isSaved ? 'saved' : ''}" title="${isSaved ? 'Remove bookmark' : 'Save opportunity'}" data-action="toggle-save" data-id="${escapeHtml(opp.id)}">
                    <i class="fa ${isSaved ? 'fa-bookmark' : 'fa-bookmark-o'}" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            </div>
          </article>
        </div>`;
      })
      .join('');
  }

  // --- SHARED COMPACT CARD RENDERER FOR INDIA & ASIA SECTIONS ---
  function renderOpportunityCards(items) {
    return items
      .map((opp) => {
        const isSaved = state.savedIds.has(opp.id);
        const urgency = getDeadlineUrgency(opp.deadline);
        const catMeta = CATEGORY_META[opp.category] || { label: opp.category };
        const regionCls = String(opp.region).toLowerCase() === 'india' ? 'india' : '';
        return `
        <div class="col-sm-6 col-lg-4 mb-2">
          <article class="ol-card" data-opp-id="${escapeHtml(opp.id)}">
            <div class="ol-card-top">
              <div class="ol-card-badges">
                <span class="ol-cat-chip">
                  <i class="fa ${getCategoryIcon(opp.category)}" aria-hidden="true"></i>
                  ${escapeHtml(catMeta.label)}
                </span>
                <span class="ol-region-chip ${regionCls}">${escapeHtml(opp.region || 'Global')}</span>
              </div>
              <div class="ol-card-org">
                <i class="fa fa-building-o" aria-hidden="true"></i>
                <span>${escapeHtml(opp.organization)}</span>
              </div>
            </div>
            <div class="ol-card-body">
              <h5>${escapeHtml(opp.title)}</h5>
              <div class="ol-card-meta">
                <div>
                  <i class="fa fa-calendar" aria-hidden="true"></i>
                  <span class="${urgency.urgent ? 'ol-deadline-urgent' : ''}">
                    Last Date: ${escapeHtml(opp.deadlineLabel || opp.deadline || 'Rolling')}
                  </span>
                </div>
                <div>
                  <i class="fa fa-map-marker" aria-hidden="true"></i>
                  <span>${escapeHtml(opp.location || opp.region)}</span>
                </div>
                <div>
                  <i class="fa fa-money" aria-hidden="true"></i>
                  <span>${escapeHtml(opp.funding || 'Verify on portal')}</span>
                </div>
              </div>
              <p class="ol-card-qual">${escapeHtml(opp.qualifications)}</p>
              <div class="ol-card-footer">
                <a class="ol-apply-link" href="${safeUrl(opp.url)}" target="_blank" rel="noopener noreferrer">
                  Apply / Source <i class="fa fa-external-link"></i>
                </a>
                <div class="ol-card-actions">
                  <button type="button" class="ol-circle-btn" title="AI Summary & Bullet Points" data-action="ai-summarize" data-id="${escapeHtml(opp.id)}">
                    <i class="fa fa-magic" aria-hidden="true"></i>
                  </button>
                  <button type="button" class="ol-circle-btn ghost ${isSaved ? 'saved' : ''}" title="Save opportunity" data-action="toggle-save" data-id="${escapeHtml(opp.id)}">
                    <i class="fa ${isSaved ? 'fa-bookmark' : 'fa-bookmark-o'}" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            </div>
          </article>
        </div>`;
      })
      .join('');
  }

  function renderIndiaSection() {
    const grid = document.getElementById('indiaGrid');
    if (!grid) return;
    let items = state.opportunities.filter((o) => String(o.region).toLowerCase() === 'india');

    if (state.indiaFilter !== 'all') {
      items = items.filter((o) => {
        const hay = `${o.title} ${o.organization} ${o.category} ${(o.tags || []).join(' ')} ${o.description}`.toLowerCase();
        if (state.indiaFilter === 'iit-nit') return /\biit\b|\biits\b|\bnit\b|\bnits\b|surge|spark|srip/.test(hay);
        if (state.indiaFilter === 'iisc-isi-iiser') return /\biisc\b|\bisi\b|\biiser\b|statistical|science/.test(hay);
        if (state.indiaFilter === 'govt-pm') return /pm internship|govt|government|niti|meity|isro|drdo|dst|csir|pmrf|ministry/.test(hay);
        if (state.indiaFilter === 'summer-winter') return /summer|winter|srfp|surge|spark|research/.test(hay);
        if (state.indiaFilter === 'jobs-exams') return ['jobs', 'fellowships', 'exams', 'higher-studies'].includes(o.category);
        return true;
      });
    }

    if (items.length === 0) {
      grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">No India opportunities match this filter yet. Try another pill or click <strong>Live Scrape Now</strong>.</div>`;
      return;
    }
    grid.innerHTML = renderOpportunityCards(items);
  }

  function renderAsiaSection() {
    const grid = document.getElementById('asiaGrid');
    if (!grid) return;
    let items = state.opportunities.filter((o) => {
      const reg = String(o.region).toLowerCase();
      const hay = `${o.region} ${o.location} ${o.title} ${(o.tags || []).join(' ')}`.toLowerCase();
      return reg === 'asia' || /singapore|japan|korea|taiwan|hong kong|china|uae|saudi|kaust|oist|nus|ntu|kaist|mbzuai/.test(hay);
    });

    if (state.asiaFilter !== 'all') {
      items = items.filter((o) => {
        const hay = `${o.title} ${o.organization} ${o.location} ${(o.tags || []).join(' ')}`.toLowerCase();
        if (state.asiaFilter === 'singapore') return /singapore|nus|ntu|a\*star|sipga/.test(hay);
        if (state.asiaFilter === 'japan') return /japan|oist|mext|tokyo|kyoto|osaka/.test(hay);
        if (state.asiaFilter === 'korea') return /korea|kaist|gks|kgsp|snu|postech/.test(hay);
        if (state.asiaFilter === 'china-hk-tw') return /china|hong kong|taiwan|csc|hkpfs|sinica|tigp|tsinghua|peking/.test(hay);
        if (state.asiaFilter === 'middle-east') return /uae|saudi|abu dhabi|kaust|mbzuai|middle east/.test(hay);
        return true;
      });
    }

    if (items.length === 0) {
      grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">No Asia opportunities match this filter right now.</div>`;
      return;
    }
    grid.innerHTML = renderOpportunityCards(items);
  }

  // --- COLD MAILING DIRECTORY ---
  async function loadColdMailingContacts() {
    const grid = document.getElementById('coldMailGrid');
    if (!grid) return;
    try {
      const res = await fetch('/api/contacts');
      const data = await res.json();
      state.contacts = Array.isArray(data.items) ? data.items : [];
      renderColdMailingDirectory();
    } catch {
      grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">Start the backend server (<code>npm start</code>) to load the official Cold Mailing Directory.</div>`;
    }
  }

  function renderColdMailingDirectory() {
    const grid = document.getElementById('coldMailGrid');
    if (!grid) return;

    const q = (document.getElementById('cmSearchInput')?.value || '').trim().toLowerCase();
    const type = (document.getElementById('cmTypeSelect')?.value || 'all').toLowerCase();
    const region = (document.getElementById('cmRegionSelect')?.value || 'all').toLowerCase();
    const interest = (document.getElementById('cmInterestSelect')?.value || 'all').toLowerCase();

    let list = [...state.customContacts, ...state.contacts];

    if (type !== 'all') list = list.filter((c) => c.type === type);
    if (region !== 'all') list = list.filter((c) => String(c.region).toLowerCase() === region);
    if (interest !== 'all') {
      list = list.filter((c) =>
        (c.interests || []).some((i) => String(i).toLowerCase().includes(interest))
      );
      list.sort((a, b) => {
        const ai = (a.interests || []).findIndex((i) => String(i).toLowerCase().includes(interest));
        const bi = (b.interests || []).findIndex((i) => String(i).toLowerCase().includes(interest));
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });
    }
    if (q) {
      list = list.filter((c) => {
        const hay = `${c.name} ${c.organization} ${c.location} ${c.email} ${c.role} ${c.note} ${(c.interests || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const countEl = document.getElementById('cmResultCount');
    if (countEl) countEl.textContent = `Showing ${list.length} official contact${list.length === 1 ? '' : 's'}`;

    if (list.length === 0) {
      grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">No matching professors or companies found. Try another keyword or add your own contact above.</div>`;
      return;
    }

    grid.innerHTML = list
      .map((c) => {
        const isCompany = c.type === 'company';
        const tags = (c.interests || [])
          .map((t) => `<span class="ol-interest-tag">${escapeHtml(t)}</span>`)
          .join('');
        return `
        <div class="col-sm-6 col-lg-4">
          <div class="ol-cold-card">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="ol-cold-type-badge ${isCompany ? 'company' : ''}">
                <i class="fa ${isCompany ? 'fa-building' : 'fa-university'}"></i>
                ${isCompany ? 'Company' : 'Professor / Lab'}
              </span>
              <span class="ol-region-chip ${String(c.region).toLowerCase() === 'india' ? 'india' : ''}">${escapeHtml(c.region || 'Global')}</span>
            </div>
            <h6 class="font-weight-bold mb-1" style="color:#222831;">${escapeHtml(c.organization)}</h6>
            <div class="small text-muted mb-1">${escapeHtml(c.name)}</div>
            <div class="ol-cold-email-box">
              <span>${escapeHtml(c.email)}</span>
              <button type="button" class="btn btn-sm btn-outline-dark py-0 px-2" title="Copy email" data-action="copy-email" data-email="${escapeHtml(c.email)}">
                <i class="fa fa-copy"></i>
              </button>
            </div>
            <div class="mb-2">${tags}</div>
            ${c.note ? `<p class="small text-muted mb-2" style="font-size:12px;">${escapeHtml(c.note)}</p>` : ''}
            <div class="mt-auto pt-2 d-flex justify-content-between align-items-center" style="border-top:1px solid #eef0f4;gap:6px;">
              ${c.directoryUrl ? `<a href="${safeUrl(c.directoryUrl)}" target="_blank" rel="noopener noreferrer" class="small font-weight-bold" style="color:#222831;">Faculty / Portal <i class="fa fa-external-link"></i></a>` : '<span></span>'}
              <button type="button" class="ol-action-pill gold py-1 px-3" style="font-size:12px;" data-action="draft-cold-email" data-id="${escapeHtml(c.id)}">
                <i class="fa fa-magic"></i> AI Cold Email
              </button>
            </div>
          </div>
        </div>`;
      })
      .join('');
  }

  async function openColdEmailModal(contactId, purpose = 'internship') {
    const all = [...state.customContacts, ...state.contacts];
    const contact = all.find((c) => c.id === contactId);
    if (!contact) return;

    state.currentColdContact = contact;
    state.currentColdPurpose = purpose;

    document.getElementById('coldEmailModalLabel').textContent = `Cold Email → ${contact.organization}`;
    document.getElementById('coldEmailSubtitle').textContent = `${contact.name} · ${contact.email}`;
    document.getElementById('coldEmailSubject').value = 'Generating subject...';
    document.getElementById('coldEmailBody').textContent = 'Drafting personalized cold email...';
    $('#coldEmailModal').modal('show');

    try {
      const payload = {
        profile: state.profile,
        purpose,
        ...(contact.isCustom ? { customContact: contact } : { contactId: contact.id }),
      };
      const res = await fetch('/api/ai/cold-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      const subj = data.subject || `Inquiry regarding ${purpose} at ${contact.organization}`;
      const body = data.email || '';
      document.getElementById('coldEmailSubject').value = subj;
      document.getElementById('coldEmailBody').textContent = body;
      const mailto = `mailto:${encodeURIComponent(contact.email)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
      document.getElementById('btnOpenMailto').href = mailto;
    } catch {
      document.getElementById('coldEmailBody').textContent = 'Could not generate cold email right now.';
    }
  }

  // --- AI FEATURES ---
  async function openAiSummary(oppId) {
    const opp = state.opportunities.find((o) => o.id === oppId);
    if (!opp) return;
    state.currentModalOpp = opp;

    const titleEl = document.getElementById('aiModalTitle');
    const subEl = document.getElementById('aiModalSubtitle');
    const bodyEl = document.getElementById('aiModalBody');
    const applyBtn = document.getElementById('aiModalApplyBtn');

    if (titleEl) titleEl.textContent = opp.title;
    if (subEl) subEl.textContent = `${opp.organization} · Deadline: ${opp.deadlineLabel || opp.deadline}`;
    if (applyBtn) applyBtn.href = safeUrl(opp.url);
    if (bodyEl) {
      bodyEl.innerHTML = `<div class="text-center py-4"><i class="fa fa-spinner fa-spin fa-2x" style="color:#ffbe33;"></i><p class="mt-2 mb-0">Generating structured bullet-point summary...</p></div>`;
    }
    $('#aiSummaryModal').modal('show');

    try {
      const res = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opportunityId: opp.id, profile: state.profile }),
      });
      const data = await res.json();
      let html = renderSafeMarkdown(data.summary || 'No summary returned.');
      if (data.notice) {
        html = `<div class="alert alert-warning py-2 px-3 small mb-3"><i class="fa fa-info-circle"></i> ${escapeHtml(data.notice)}</div>` + html;
      }
      if (bodyEl) bodyEl.innerHTML = `<div class="ol-ai-output">${html}</div>`;
    } catch {
      if (bodyEl) bodyEl.innerHTML = `<div class="alert alert-danger">Failed to load AI summary. Check that the server is running.</div>`;
    }
  }

  async function generateDraftInModal(docType) {
    const opp = state.currentModalOpp;
    if (!opp) return;
    const bodyEl = document.getElementById('aiModalBody');
    if (bodyEl) {
      bodyEl.innerHTML = `<div class="text-center py-4"><i class="fa fa-spinner fa-spin fa-2x" style="color:#ffbe33;"></i><p class="mt-2 mb-0">Drafting tailored ${escapeHtml(docType.toUpperCase())}...</p></div>`;
    }
    try {
      const res = await fetch('/api/ai/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opportunityId: opp.id, profile: state.profile, docType }),
      });
      const data = await res.json();
      if (bodyEl) {
        bodyEl.innerHTML = `<div class="ol-ai-output">${renderSafeMarkdown(data.draft || '')}</div>`;
      }
    } catch {
      toast('Could not generate draft right now.');
    }
  }

  async function runAiMatchSort() {
    const btn = document.getElementById('btnAiMatch');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fa fa-spinner fa-spin"></i> Matching...`;
    }
    try {
      const res = await fetch('/api/ai/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: state.profile }),
      });
      const data = await res.json();
      state.aiMatchMap = {};
      if (Array.isArray(data.matches)) {
        for (const m of data.matches) {
          state.aiMatchMap[m.id] = m;
        }
      }
      state.sortByMatch = true;
      renderOpportunities();
      toast(
        data.aiMode === 'gemini'
          ? 'Opportunities ranked by Gemini AI for your profile!'
          : 'Opportunities ranked by smart profile match! Add GEMINI_API_KEY in .env for deep AI ranking.'
      );
    } catch {
      toast('Could not run AI matcher.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa fa-magic"></i> AI Sort for Me`;
      }
    }
  }

  async function runDailyDigest() {
    const out = document.getElementById('aiDigestOutput');
    if (out) {
      out.innerHTML = `<i class="fa fa-spinner fa-spin"></i> Generating daily briefing...`;
    }
    try {
      const res = await fetch('/api/ai/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: state.profile }),
      });
      const data = await res.json();
      if (out) out.innerHTML = renderSafeMarkdown(data.digest || '');
    } catch {
      if (out) out.textContent = 'Could not generate digest.';
    }
  }

  async function askAiAssistant(e) {
    e.preventDefault();
    const input = document.getElementById('aiChatInput');
    const log = document.getElementById('aiChatLog');
    if (!input || !log) return;
    const question = input.value.trim();
    if (!question) return;

    log.innerHTML += `<div class="mb-2 text-right"><span class="d-inline-block px-3 py-2 rounded" style="background:#222831;color:#fff;font-size:13px;">${escapeHtml(question)}</span></div>`;
    input.value = '';
    log.scrollTop = log.scrollHeight;

    const thinkingId = `think-${Date.now()}`;
    log.innerHTML += `<div id="${thinkingId}" class="mb-2"><span class="d-inline-block px-3 py-2 rounded bg-light small"><i class="fa fa-spinner fa-spin"></i> Thinking...</span></div>`;

    try {
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, profile: state.profile }),
      });
      const data = await res.json();
      const el = document.getElementById(thinkingId);
      if (el) {
        el.innerHTML = `<div class="ol-ai-output py-2 px-3 small">${renderSafeMarkdown(data.answer || '')}</div>`;
      }
      log.scrollTop = log.scrollHeight;
    } catch {
      const el = document.getElementById(thinkingId);
      if (el) el.textContent = 'Error reaching AI assistant.';
    }
  }

  // --- LIVE SCRAPER ---
  async function runLiveScrape() {
    const btn = document.getElementById('btnLiveScrape');
    const status = document.getElementById('scrapeLiveStatus');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fa fa-spinner fa-spin"></i> Scraping...`;
    }
    if (status) status.textContent = 'Scraping live feeds (Remotive, Arbeitnow, ReliefWeb & custom URLs)...';

    try {
      const res = await fetch('/api/scrape/run', { method: 'POST' });
      const data = await res.json();
      if (data.result && !data.result.skipped) {
        toast(`Live scrape done! Added ${data.result.addedCount || 0} new opportunities.`);
        if (status) {
          status.textContent = `Fetched ${data.result.fetchedTotal || 0} items · Added ${data.result.addedCount || 0} new · Total stored: ${data.result.totalStored || 0}`;
        }
        await loadOpportunities();
        await loadNotifications();
      } else {
        toast('Scrape already running or skipped.');
      }
    } catch {
      toast('Live scrape failed. Check network or server logs.');
      if (status) status.textContent = 'Live scrape encountered an error.';
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa fa-refresh"></i> Live Scrape Now`;
      }
    }
  }

  async function loadCustomSources() {
    const listEl = document.getElementById('customSourcesList');
    if (!listEl) return;
    try {
      const res = await fetch('/api/scrape/status');
      const data = await res.json();
      const sources = Array.isArray(data.customSources) ? data.customSources : [];
      if (sources.length === 0) {
        listEl.innerHTML = `<span class="small text-light" style="opacity:0.7;">No custom URLs added yet. Add any university, scholarship, or careers page above!</span>`;
        return;
      }
      listEl.innerHTML = sources
        .map(
          (s) =>
            `<span class="ol-source-pill"><i class="fa fa-globe" style="color:#ffbe33;"></i> ${escapeHtml(s.name)} <button type="button" data-action="remove-source" data-id="${escapeHtml(s.id)}" title="Remove">&times;</button></span>`
        )
        .join('');
    } catch {
      // ignore
    }
  }

  async function submitCustomScrape(e) {
    e.preventDefault();
    const url = document.getElementById('customScrapeUrl').value.trim();
    const name = document.getElementById('customScrapeName').value.trim();
    const category = document.getElementById('customScrapeCategory').value;
    const region = document.getElementById('customScrapeRegion').value;
    const btn = document.getElementById('btnCustomScrape');

    if (!url) return;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fa fa-spinner fa-spin"></i> Scraping...`;
    }
    try {
      const res = await fetch('/api/scrape/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, name, category, region, saveSource: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not scrape URL.');
      } else {
        toast(`Scraped ${data.fetched} items · Added ${data.added} new!`);
        document.getElementById('customScrapeForm').reset();
        await loadCustomSources();
        await loadOpportunities();
      }
    } catch {
      toast('Error connecting to scraper endpoint.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa fa-plus-circle"></i> Scrape & Watch URL`;
      }
    }
  }

  async function showNativePopup({ title, body, url = '/', tag = 'opportunity-lens-alert' }) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const options = {
      body: body || 'New opportunity update available on Opportunity Lens.',
      icon: '/images/icon-192.png',
      badge: '/images/icon-192.png',
      vibrate: [150, 80, 150],
      tag,
      renotify: true,
      data: { url },
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          await reg.showNotification(title || 'Opportunity Lens', options);
          return true;
        }
      }
      const n = new Notification(title || 'Opportunity Lens', options);
      n.onclick = () => {
        window.focus();
        if (url && url !== '/') window.location.href = url;
      };
      return true;
    } catch {
      return false;
    }
  }

  // --- NOTIFICATIONS & WEB PUSH ---
  async function loadNotifications() {
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      const badge = document.getElementById('notifUnreadBadge');
      const list = document.getElementById('notifDropdownList');
      const unread = data.unread || 0;
      const items = Array.isArray(data.items) ? data.items : [];

      if (unread > state.lastKnownNotifCount && state.lastKnownNotifCount > 0) {
        playAlertChime();
        const newest = items.find((n) => !n.read) || items[0];
        if (newest) {
          showNativePopup({
            title: newest.title,
            body: newest.body,
            url: newest.url || '/',
            tag: newest.id,
          });
        }
      }
      state.lastKnownNotifCount = unread;

      if (badge) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.style.display = unread > 0 ? 'inline-block' : 'none';
      }

      if (list) {
        if (items.length === 0) {
          list.innerHTML = `<div class="p-3 text-center text-muted small">No alerts yet. Click <strong>Test Alert</strong> or run a live scrape!</div>`;
        } else {
          list.innerHTML = items
            .map(
              (n) => `
            <div class="ol-notif-item ${n.read ? '' : 'unread'}" data-url="${escapeHtml(n.url || '/')}">
              <div class="n-title">${escapeHtml(n.title)}</div>
              <div class="n-body">${escapeHtml(n.body)}</div>
              <div class="n-time"><i class="fa fa-clock-o"></i> ${escapeHtml(timeAgo(n.createdAt))} · ${escapeHtml(n.category)}</div>
            </div>`
            )
            .join('');
        }
      }
    } catch {
      // ignore offline
    }
  }

  async function enablePushNotifications() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      toast('Push notifications are not supported in this browser.');
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      toast('Notification permission was denied. Enable it in browser settings.');
      return;
    }

    try {
      const reg = (await navigator.serviceWorker.ready) || (await registerServiceWorker());
      const keyRes = await fetch('/api/push/public-key');
      const { publicKey } = await keyRes.json();

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      const categories = readJson(STORAGE_PUSH_CATS, state.profile.categories || []);
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub, categories }),
      });

      toast('Native Push Notifications Enabled! You will receive alerts on this device.');
      playAlertChime();
    } catch (err) {
      toast('Push setup completed in-app. Use HTTPS/localhost for native OS push.');
    }
  }

  async function sendTestNotification() {
    if ('Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
    try {
      await fetch('/api/push/test', { method: 'POST' });
    } catch {
      // still show local native popup even if backend push endpoint is cold
    }
    const popped = await showNativePopup({
      title: 'Opportunity Lens Alerts Active!',
      body: 'You will receive instant pop-up alerts on this device whenever new opportunities arrive.',
      url: '/',
      tag: `test-${Date.now()}`,
    });
    playAlertChime();
    toast(
      popped
        ? 'Native pop-up notification triggered on this device!'
        : 'Alert logged in Notification Bell! Click "Enable Push" to allow OS pop-ups.'
    );
    await loadNotifications();
  }

  async function markAllNotificationsRead() {
    try {
      await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      await loadNotifications();
    } catch {
      // ignore
    }
  }

  // --- PROFILE MODAL ---
  function hydrateProfileForm() {
    const p = state.profile || {};
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v || '';
    };
    set('profName', p.name);
    set('profEducation', p.educationLevel);
    set('profMajor', p.major);
    set('profYear', p.yearOrExperience);
    set('profGpa', p.gpa);
    set('profCountry', p.country || 'India');
    set('profRegions', Array.isArray(p.preferredRegions) ? p.preferredRegions.join(', ') : '');
    set('profSkills', Array.isArray(p.skills) ? p.skills.join(', ') : '');
    set('profInterests', Array.isArray(p.interests) ? p.interests.join(', ') : '');
    set('profGoals', p.goals);

    document.querySelectorAll('input[name="profCategory"]').forEach((cb) => {
      cb.checked = Array.isArray(p.categories) ? p.categories.includes(cb.value) : true;
    });
  }

  function saveProfileForm(e) {
    e.preventDefault();
    const listify = (id) =>
      (document.getElementById(id).value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const categories = [];
    document.querySelectorAll('input[name="profCategory"]:checked').forEach((cb) => {
      categories.push(cb.value);
    });

    state.profile = {
      name: document.getElementById('profName').value.trim(),
      educationLevel: document.getElementById('profEducation').value.trim(),
      major: document.getElementById('profMajor').value.trim(),
      yearOrExperience: document.getElementById('profYear').value.trim(),
      gpa: document.getElementById('profGpa').value.trim(),
      country: document.getElementById('profCountry').value.trim(),
      preferredRegions: listify('profRegions'),
      skills: listify('profSkills'),
      interests: listify('profInterests'),
      categories,
      goals: document.getElementById('profGoals').value.trim(),
    };

    writeJson(STORAGE_PROFILE, state.profile);
    writeJson(STORAGE_PUSH_CATS, categories);
    $('#profileModal').modal('hide');
    toast('Profile saved! Click "AI Sort for Me" to personalize opportunities.');
  }

  // --- EVENT BINDINGS ---
  function bindEvents() {
    // Filter tabs
    document.querySelectorAll('.filters_menu li[data-cat]').forEach((li) => {
      li.addEventListener('click', () => {
        document.querySelectorAll('.filters_menu li').forEach((el) => el.classList.remove('active'));
        li.classList.add('active');
        state.activeCategory = li.getAttribute('data-cat');
        renderOpportunities();
      });
    });

    // Quick section links
    document.querySelectorAll('[data-jump-cat]').forEach((link) => {
      link.addEventListener('click', (e) => {
        const cat = link.getAttribute('data-jump-cat');
        const targetTab = document.querySelector(`.filters_menu li[data-cat="${cat}"]`);
        if (targetTab) {
          targetTab.click();
          const sec = document.getElementById('opportunities');
          if (sec) {
            e.preventDefault();
            sec.scrollIntoView({ behavior: 'smooth' });
          }
        }
      });
    });

    // Search & region
    const searchInput = document.getElementById('olSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value.trim();
        renderOpportunities();
      });
    }
    const regionSelect = document.getElementById('olRegionSelect');
    if (regionSelect) {
      regionSelect.addEventListener('change', (e) => {
        state.activeRegion = e.target.value;
        renderOpportunities();
      });
    }

    // Card delegated actions
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');

      if (action === 'install-pwa') {
        triggerInstallApp();
      } else if (action === 'ai-summarize') {
        openAiSummary(id);
      } else if (action === 'toggle-save') {
        if (state.savedIds.has(id)) {
          state.savedIds.delete(id);
          toast('Removed from saved bookmarks.');
        } else {
          state.savedIds.add(id);
          toast('Saved to your bookmarks!');
        }
        writeJson(STORAGE_SAVED, Array.from(state.savedIds));
        renderFilterCounts();
        renderOpportunities();
      } else if (action === 'remove-source') {
        await fetch(`/api/scrape/sources/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadCustomSources();
        toast('Custom scraper source removed.');
      } else if (action === 'copy-email') {
        const email = btn.getAttribute('data-email');
        if (email && navigator.clipboard) {
          await navigator.clipboard.writeText(email).catch(() => {});
          toast(`Copied: ${email}`);
        }
      } else if (action === 'draft-cold-email') {
        openColdEmailModal(id, state.currentColdPurpose || 'internship');
      }
    });

    // India & Asia sub-filter pills
    document.querySelectorAll('#indiaSubPills li[data-india-filter]').forEach((li) => {
      li.addEventListener('click', () => {
        document.querySelectorAll('#indiaSubPills li').forEach((el) => el.classList.remove('active'));
        li.classList.add('active');
        state.indiaFilter = li.getAttribute('data-india-filter');
        renderIndiaSection();
      });
    });
    document.querySelectorAll('#asiaSubPills li[data-asia-filter]').forEach((li) => {
      li.addEventListener('click', () => {
        document.querySelectorAll('#asiaSubPills li').forEach((el) => el.classList.remove('active'));
        li.classList.add('active');
        state.asiaFilter = li.getAttribute('data-asia-filter');
        renderAsiaSection();
      });
    });

    // Cold mailing search, filters & interest sort
    ['cmSearchInput', 'cmTypeSelect', 'cmRegionSelect', 'cmInterestSelect'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener(id === 'cmSearchInput' ? 'input' : 'change', renderColdMailingDirectory);
      }
    });

    // Add custom contact form
    const addContactForm = document.getElementById('addCustomContactForm');
    if (addContactForm) {
      addContactForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const entry = {
          id: `custom-${Date.now()}`,
          isCustom: true,
          name: document.getElementById('ccName').value.trim(),
          organization: document.getElementById('ccOrg').value.trim(),
          email: document.getElementById('ccEmail').value.trim(),
          type: document.getElementById('ccType').value,
          region: document.getElementById('ccRegion').value,
          location: document.getElementById('ccRegion').value,
          interests: (document.getElementById('ccInterests').value || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          note: 'Added privately by you.',
        };
        state.customContacts.unshift(entry);
        writeJson(STORAGE_CUSTOM_CONTACTS, state.customContacts);
        addContactForm.reset();
        renderColdMailingDirectory();
        toast(`Saved contact for ${entry.organization}!`);
      });
    }

    // Cold email modal purpose buttons & copy
    document.querySelectorAll('[data-email-purpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.currentColdContact) {
          openColdEmailModal(state.currentColdContact.id, btn.getAttribute('data-email-purpose'));
        }
      });
    });
    const copyColdBtn = document.getElementById('btnCopyColdEmail');
    if (copyColdBtn) {
      copyColdBtn.addEventListener('click', async () => {
        const subj = document.getElementById('coldEmailSubject').value;
        const body = document.getElementById('coldEmailBody').textContent;
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(`Subject: ${subj}\n\n${body}`).catch(() => {});
          toast('Full cold email copied to clipboard!');
        }
      });
    }

    // Notification dropdown toggle
    const bellBtn = document.getElementById('notifBellBtn');
    const dropdown = document.getElementById('notifDropdown');
    if (bellBtn && dropdown) {
      bellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdown.classList.toggle('open');
        if (dropdown.classList.contains('open')) {
          loadNotifications();
        }
      });
      document.addEventListener('click', (e) => {
        if (!dropdown.contains(e.target) && e.target !== bellBtn) {
          dropdown.classList.remove('open');
        }
      });
    }

    const bindClick = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };

    bindClick('btnEnablePush', enablePushNotifications);
    bindClick('btnTestPush', sendTestNotification);
    bindClick('btnMarkAllRead', markAllNotificationsRead);
    bindClick('btnToggleSound', () => {
      state.soundEnabled = !state.soundEnabled;
      writeJson(STORAGE_SOUND, state.soundEnabled);
      toast(`Alert sound ${state.soundEnabled ? 'enabled' : 'muted'}.`);
    });
    bindClick('btnLiveScrape', runLiveScrape);
    bindClick('btnAiMatch', runAiMatchSort);
    bindClick('btnDailyDigest', runDailyDigest);
    bindClick('btnDraftSop', () => generateDraftInModal('sop'));
    bindClick('btnDraftCover', () => generateDraftInModal('cover'));
    bindClick('btnDraftEmail', () => generateDraftInModal('email'));
    bindClick('btnOpenProfile', () => {
      hydrateProfileForm();
      $('#profileModal').modal('show');
    });

    const profileForm = document.getElementById('profileForm');
    if (profileForm) profileForm.addEventListener('submit', saveProfileForm);

    const customScrapeForm = document.getElementById('customScrapeForm');
    if (customScrapeForm) customScrapeForm.addEventListener('submit', submitCustomScrape);

    const aiChatForm = document.getElementById('aiChatForm');
    if (aiChatForm) aiChatForm.addEventListener('submit', askAiAssistant);

    // Current year in footer
    const yearEl = document.getElementById('displayYear');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    // Respect hash category on initial load
    const hash = window.location.hash.replace('#', '');
    if (hash && CATEGORY_META[hash]) {
      const tab = document.querySelector(`.filters_menu li[data-cat="${hash}"]`);
      if (tab) {
        document.querySelectorAll('.filters_menu li').forEach((el) => el.classList.remove('active'));
        tab.classList.add('active');
        state.activeCategory = hash;
      }
    }
  }

  // --- BOOTSTRAP ---
  document.addEventListener('DOMContentLoaded', () => {
    registerServiceWorker();
    bindEvents();
    hydrateProfileForm();
    fetchHealth();
    loadOpportunities();
    loadColdMailingContacts();
    loadCustomSources();
    loadNotifications();

    // Poll notifications every 60 seconds like a live feed
    setInterval(loadNotifications, 60000);
  });
})();
