'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cheerio = require('cheerio');
const { buildSeedOpportunities } = require('./seedData');
const { validateSafeExternalUrl, sanitizeText, sanitizeHttpUrl } = require('./security');
const { broadcastPush } = require('./pushService');

const os = require('os');
const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'opportunity-lens-data')
  : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'opportunities.json');
const SOURCES_FILE = path.join(DATA_DIR, 'sources.json');
const LOG_FILE = path.join(DATA_DIR, 'scrape-log.json');

const FETCH_TIMEOUT_MS = 12000;
const USER_AGENT = 'OpportunityLensBot/1.0 (+https://opportunitylens.app; created by Debnil Pal)';

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function makeStableId(prefix, key) {
  const hash = crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 12);
  return `${prefix}-${hash}`;
}

function stripHtml(html) {
  if (!html) return '';
  const $ = cheerio.load(String(html));
  return sanitizeText($.text().replace(/\s+/g, ' '), 500);
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/html, application/xml, text/xml;q=0.9',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function getOpportunities() {
  ensureDataDir();
  const seedItems = buildSeedOpportunities();
  let items = readJson(DB_FILE, null);
  if (!Array.isArray(items) || items.length === 0) {
    items = seedItems;
    writeJson(DB_FILE, items);
    return items;
  }
  // Ensure any newly added curated seed items (India/Asia/etc.) are always merged in
  const { merged, newlyAdded } = mergeOpportunities(items, seedItems);
  if (newlyAdded.length > 0) {
    writeJson(DB_FILE, merged);
    return merged;
  }
  return items;
}

function saveOpportunities(items) {
  writeJson(DB_FILE, items);
}

function getCustomSources() {
  return readJson(SOURCES_FILE, []);
}

function addCustomSource({ name, url, category = 'scholarships', region = 'International' }) {
  const list = getCustomSources();
  const entry = {
    id: makeStableId('src', url),
    name: sanitizeText(name || url, 100),
    url,
    category: sanitizeText(category, 40) || 'scholarships',
    region: sanitizeText(region, 40) || 'International',
    addedAt: new Date().toISOString(),
  };
  const idx = list.findIndex((s) => s.url === url);
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.unshift(entry);
  }
  writeJson(SOURCES_FILE, list);
  return entry;
}

function removeCustomSource(id) {
  const list = getCustomSources();
  const filtered = list.filter((s) => s.id !== id);
  writeJson(SOURCES_FILE, filtered);
  return filtered.length !== list.length;
}

function getLastScrapeLog() {
  return readJson(LOG_FILE, { lastRun: null, sources: [], addedCount: 0 });
}

function detectCategoryFromText(text, fallback = 'jobs') {
  const lower = String(text || '').toLowerCase();
  if (lower.includes('scholarship')) return 'scholarships';
  if (lower.includes('fellowship')) return 'fellowships';
  if (lower.includes('intern') || lower.includes('summer research')) return 'internships';
  if (lower.includes('phd') || lower.includes('master') || lower.includes('msc') || lower.includes('admission')) {
    return 'higher-studies';
  }
  if (lower.includes('exam') || lower.includes('gate') || lower.includes('gre') || lower.includes('net')) {
    return 'exams';
  }
  return fallback;
}

function extractDeadlineFromText(text) {
  const match = String(text || '').match(
    /(?:deadline|last date|apply by|closes?|due)[:\s-]*([A-Za-z]{3,9}\s+\d{1,2},?\s*\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2})/i
  );
  return match ? sanitizeText(match[1], 40) : null;
}

/**
 * Live Source 1: Remotive Public Jobs API (Software, AI/ML, Data, DevOps, Product)
 */
async function scrapeRemotive() {
  const url = 'https://remotive.com/api/remote-jobs?limit=18';
  const res = await fetchWithTimeout(url);
  const data = await res.json();
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];

  return jobs.slice(0, 15).map((job) => {
    const cleanUrl = sanitizeHttpUrl(job.url);
    const location = sanitizeText(job.candidate_required_location || 'Remote (Global)', 90);
    const isIntern = /intern/i.test(job.title || '') || job.job_type === 'internship';
    return {
      id: makeStableId('rem', job.id || cleanUrl),
      title: sanitizeText(job.title, 140),
      organization: sanitizeText(job.company_name || 'Tech Company', 100),
      category: isIntern ? 'internships' : 'jobs',
      region: /india/i.test(location) ? 'India' : 'International',
      location,
      deadline: 'Rolling',
      deadlineLabel: 'Rolling (Live)',
      funding: sanitizeText(job.salary || 'Competitive Compensation', 90),
      qualifications: sanitizeText(
        `Role: ${job.job_type || 'Full-time'} · Category: ${job.category || 'Software/Tech'} · Check posting for exact experience & stack requirements.`,
        260
      ),
      description: stripHtml(job.description).slice(0, 320) || 'Live remote tech opportunity scraped from Remotive.',
      applicationSteps: [
        'Open the official job link and review the required tech stack.',
        'Submit your tailored resume, portfolio/GitHub, and brief note.',
        'Apply early as remote roles often close quickly once shortlisted.',
      ],
      tags: [
        'Live Scraped',
        'Remote',
        sanitizeText(job.category || 'Tech', 30),
        isIntern ? 'Internship' : 'Job',
      ].filter(Boolean),
      url: cleanUrl,
      source: 'Remotive Live Feed',
      verified: true,
      featured: false,
      createdAt: job.publication_date || new Date().toISOString(),
    };
  }).filter((item) => item.url && item.title);
}

/**
 * Live Source 2: Arbeitnow Public Jobs API (Global / Europe / Remote Tech & Internships)
 */
async function scrapeArbeitnow() {
  const url = 'https://www.arbeitnow.com/api/job-board-api';
  const res = await fetchWithTimeout(url);
  const data = await res.json();
  const jobs = Array.isArray(data.data) ? data.data : [];

  return jobs.slice(0, 14).map((job) => {
    const cleanUrl = sanitizeHttpUrl(job.url);
    const title = sanitizeText(job.title, 140);
    const cat = detectCategoryFromText(title, 'jobs');
    return {
      id: makeStableId('arb', job.slug || cleanUrl),
      title,
      organization: sanitizeText(job.company_name || 'Global Company', 100),
      category: cat,
      region: job.remote ? 'International' : 'International',
      location: sanitizeText(job.location || (job.remote ? 'Remote / Global' : 'Europe'), 90),
      deadline: 'Rolling',
      deadlineLabel: 'Rolling (Live)',
      funding: job.remote ? 'Remote · Competitive Salary' : 'Competitive Compensation',
      qualifications: sanitizeText(
        `Tags: ${(job.tags || []).slice(0, 4).join(', ') || 'Engineering / Product / Research'}. Check listing for exact visa/degree details.`,
        260
      ),
      description: stripHtml(job.description).slice(0, 320) || 'Fresh opportunity scraped live from Arbeitnow.',
      applicationSteps: [
        'Review role description, location, and visa sponsorship availability.',
        'Submit CV and tailored cover note on the employer portal.',
      ],
      tags: ['Live Scraped', ...(Array.isArray(job.tags) ? job.tags.slice(0, 3).map((t) => sanitizeText(t, 28)) : [])].filter(Boolean),
      url: cleanUrl,
      source: 'Arbeitnow Live Feed',
      verified: true,
      featured: false,
      createdAt: job.created_at ? new Date(job.created_at * 1000).toISOString() : new Date().toISOString(),
    };
  }).filter((item) => item.url && item.title);
}

/**
 * Live Source 3: ReliefWeb Public API (Global Fellowships, Scholarships & Research Roles)
 */
async function scrapeReliefWeb() {
  const url = 'https://api.reliefweb.int/v1/jobs?appname=opportunity-lens&limit=10&profile=list&fields[include][]=title&fields[include][]=url&fields[include][]=source&fields[include][]=country&fields[include][]=date&fields[include][]=body-html&query[value]=fellowship+OR+internship+OR+scholarship+OR+research';
  const res = await fetchWithTimeout(url);
  const data = await res.json();
  const list = Array.isArray(data.data) ? data.data : [];

  return list.map((entry) => {
    const f = entry.fields || {};
    const cleanUrl = sanitizeHttpUrl(f.url);
    const title = sanitizeText(f.title, 140);
    const org = Array.isArray(f.source) && f.source[0] ? sanitizeText(f.source[0].name, 100) : 'International Organization';
    const loc = Array.isArray(f.country) && f.country[0] ? sanitizeText(f.country[0].name, 80) : 'Global';
    const closing = f.date && f.date.closing ? f.date.closing.slice(0, 10) : 'Rolling';
    const cat = detectCategoryFromText(title, 'fellowships');
    return {
      id: makeStableId('rw', entry.id || cleanUrl),
      title,
      organization: org,
      category: cat,
      region: /india/i.test(loc) ? 'India' : 'International',
      location: loc,
      deadline: closing,
      deadlineLabel: closing === 'Rolling' ? 'Rolling' : closing,
      funding: 'Stipend / Salary (See official notice)',
      qualifications: 'Check official ReliefWeb posting for education, language, and experience requirements.',
      description: stripHtml(f['body-html']).slice(0, 320) || 'Global fellowship, research, or internship notice scraped live.',
      applicationSteps: [
        'Open the official posting link.',
        'Download/review the full Terms of Reference.',
        'Submit CV, motivation letter, and references before the closing date.',
      ],
      tags: ['Live Scraped', 'Global', cat],
      url: cleanUrl,
      source: 'ReliefWeb Live Feed',
      verified: true,
      featured: false,
      createdAt: (f.date && f.date.created) || new Date().toISOString(),
    };
  }).filter((item) => item.url && item.title);
}

/**
 * Live Source 4: Hacker News Algolia Public API (Tech Jobs, Internships, Fellowships & Scholarships)
 */
async function scrapeHackerNews() {
  const url = 'https://hn.algolia.com/api/v1/search_by_date?query=hiring%20OR%20internship%20OR%20fellowship%20OR%20scholarship&tags=story&hitsPerPage=12';
  const res = await fetchWithTimeout(url);
  const data = await res.json();
  const hits = Array.isArray(data.hits) ? data.hits : [];

  return hits
    .filter((h) => h && h.title && (h.url || h.objectID))
    .slice(0, 10)
    .map((h) => {
      const link = sanitizeHttpUrl(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`);
      const title = sanitizeText(h.title, 140);
      const cat = detectCategoryFromText(title, 'jobs');
      const isIndia = /\bindia\b|\bbengaluru\b|\bbangalore\b|\bhyderabad\b|\bmumbai\b|\bdelhi\b/i.test(title);
      const isAsia = /\bsingapore\b|\bjapan\b|\btokyo\b|\bkorea\b|\basia\b|\btaiwan\b/i.test(title);
      return {
        id: makeStableId('hn', h.objectID || link),
        title,
        organization: sanitizeText(h.author ? `HN Community (${h.author})` : 'Hacker News Board', 100),
        category: cat,
        region: isIndia ? 'India' : isAsia ? 'Asia' : 'International',
        location: isIndia ? 'India / Remote' : isAsia ? 'Asia / Remote' : 'Global / Remote',
        deadline: 'Rolling',
        deadlineLabel: 'Live Post (Apply Early)',
        funding: 'Verify on official link',
        qualifications: 'Community-shared tech role, internship, fellowship, or scholarship — verify details on the linked page.',
        description: sanitizeText(h.story_text || `Live opportunity spotted on Hacker News: ${title}`, 320),
        applicationSteps: [
          'Open the linked announcement and check role/program requirements.',
          'Apply directly on the official portal or email listed in the post.',
        ],
        tags: ['Live Scraped', 'Hacker News', cat],
        url: link,
        source: 'Hacker News Live Feed',
        verified: false,
        featured: false,
        createdAt: h.created_at || new Date().toISOString(),
      };
    })
    .filter((item) => item.url && item.title);
}

/**
 * Custom HTML Web Scraper using Cheerio (with strict SSRF protection).
 */
async function scrapeCustomUrl({ url, name, category = 'scholarships', region = 'International' }) {
  const safeUrl = await validateSafeExternalUrl(url);
  const res = await fetchWithTimeout(safeUrl);
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  const items = [];
  if (contentType.includes('xml') || rawText.trim().startsWith('<?xml') || rawText.includes('<rss')) {
    const $ = cheerio.load(rawText, { xmlMode: true });
    $('item, entry').slice(0, 12).each((_, el) => {
      const title = sanitizeText($(el).find('title').first().text(), 140);
      const link = sanitizeHttpUrl(
        $(el).find('link').first().text() || $(el).find('link').first().attr('href') || safeUrl
      );
      const desc = stripHtml($(el).find('description, summary, content').first().text()).slice(0, 320);
      if (title && link) {
        items.push({
          id: makeStableId('cust', link),
          title,
          organization: sanitizeText(name || new URL(safeUrl).hostname, 100),
          category: detectCategoryFromText(`${title} ${desc}`, category),
          region,
          location: region,
          deadline: extractDeadlineFromText(desc) || 'Check Notice',
          deadlineLabel: extractDeadlineFromText(desc) || 'Check Official Page',
          funding: 'Verify on official link',
          qualifications: 'Review the scraped notice for eligibility & requirements.',
          description: desc || `Scraped from ${safeUrl}`,
          applicationSteps: ['Open the official page link and follow the application instructions.'],
          tags: ['Custom Scraped', 'RSS', category],
          url: link,
          source: `Custom: ${sanitizeText(name || new URL(safeUrl).hostname, 40)}`,
          verified: false,
          featured: false,
          createdAt: new Date().toISOString(),
        });
      }
    });
  } else {
    const $ = cheerio.load(rawText);
    const pageTitle = sanitizeText($('title').first().text() || name || new URL(safeUrl).hostname, 120);
    const metaDesc = sanitizeText($('meta[name="description"]').attr('content') || '', 280);
    const bodyText = $('body').text().replace(/\s+/g, ' ').slice(0, 1500);
    const detectedDeadline = extractDeadlineFromText(bodyText);

    // Find promising opportunity links inside the page
    const keywordRe = /scholarship|fellowship|intern|job|career|phd|admission|apply|grant|exam|position|openings?/i;
    const seen = new Set();
    $('a[href]').each((_, el) => {
      if (items.length >= 8) return false;
      const text = sanitizeText($(el).text(), 120);
      const href = $(el).attr('href');
      if (!text || text.length < 12 || !keywordRe.test(text)) return;
      let resolved = '';
      try {
        resolved = sanitizeHttpUrl(new URL(href, safeUrl).toString());
      } catch {
        return;
      }
      if (!resolved || seen.has(resolved)) return;
      seen.add(resolved);
      items.push({
        id: makeStableId('cust', resolved),
        title: text,
        organization: pageTitle.slice(0, 90),
        category: detectCategoryFromText(text, category),
        region,
        location: region,
        deadline: detectedDeadline || 'Check Notice',
        deadlineLabel: detectedDeadline || 'Verify on Portal',
        funding: 'Check official notice',
        qualifications: 'Extracted via live HTML scraping — verify full eligibility on source page.',
        description: metaDesc || `Discovered on ${pageTitle} (${safeUrl}).`,
        applicationSteps: ['Click the link to view full guidelines and submit online.'],
        tags: ['Custom Scraped', 'Web Scraper', category],
        url: resolved,
        source: `Scraper: ${sanitizeText(name || new URL(safeUrl).hostname, 40)}`,
        verified: false,
        featured: false,
        createdAt: new Date().toISOString(),
      });
    });

    // If no sub-links matched, add the page itself as an opportunity notice
    if (items.length === 0) {
      items.push({
        id: makeStableId('cust', safeUrl),
        title: pageTitle,
        organization: new URL(safeUrl).hostname,
        category,
        region,
        location: region,
        deadline: detectedDeadline || 'Check Notice',
        deadlineLabel: detectedDeadline || 'Verify on Portal',
        funding: 'Check official notice',
        qualifications: 'Extracted via live HTML scraping — verify eligibility details.',
        description: metaDesc || stripHtml(bodyText).slice(0, 300),
        applicationSteps: ['Open the official page link to review details and apply.'],
        tags: ['Custom Scraped', category],
        url: safeUrl,
        source: `Scraper: ${sanitizeText(name || new URL(safeUrl).hostname, 40)}`,
        verified: false,
        featured: false,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return items;
}

function mergeOpportunities(existing, incoming) {
  const map = new Map();
  for (const item of existing) {
    map.set(item.id, item);
  }
  const newlyAdded = [];
  for (const item of incoming) {
    if (!item || !item.id || !item.title || !item.url) continue;
    if (!map.has(item.id)) {
      map.set(item.id, item);
      newlyAdded.push(item);
    }
  }
  return {
    merged: Array.from(map.values()),
    newlyAdded,
  };
}

let isScraping = false;

async function runFullScrape({ notify = true } = {}) {
  if (isScraping) {
    return { skipped: true, reason: 'Scrape already in progress' };
  }
  isScraping = true;
  const sourceResults = [];
  const collected = [];

  try {
    const tasks = [
      { name: 'Remotive Jobs API', fn: scrapeRemotive },
      { name: 'Arbeitnow Jobs API', fn: scrapeArbeitnow },
      { name: 'ReliefWeb Fellowships/Research API', fn: scrapeReliefWeb },
      { name: 'Hacker News Live Feed', fn: scrapeHackerNews },
    ];

    const customSources = getCustomSources();
    for (const src of customSources) {
      tasks.push({
        name: `Custom: ${src.name}`,
        fn: () => scrapeCustomUrl(src),
      });
    }

    const settled = await Promise.allSettled(tasks.map((t) => t.fn()));
    settled.forEach((result, i) => {
      const taskName = tasks[i].name;
      if (result.status === 'fulfilled') {
        const arr = Array.isArray(result.value) ? result.value : [];
        collected.push(...arr);
        sourceResults.push({ name: taskName, status: 'ok', fetched: arr.length });
      } else {
        sourceResults.push({
          name: taskName,
          status: 'error',
          fetched: 0,
          error: result.reason ? String(result.reason.message || result.reason).slice(0, 120) : 'Failed',
        });
      }
    });

    const existing = getOpportunities();
    const { merged, newlyAdded } = mergeOpportunities(existing, collected);

    // Keep curated seed items + latest scraped items (cap 250 for snappy performance)
    merged.sort((a, b) => {
      if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    saveOpportunities(merged.slice(0, 250));

    const log = {
      lastRun: new Date().toISOString(),
      sources: sourceResults,
      fetchedTotal: collected.length,
      addedCount: newlyAdded.length,
      totalStored: Math.min(merged.length, 250),
    };
    writeJson(LOG_FILE, log);

    if (notify && newlyAdded.length > 0) {
      const first = newlyAdded[0];
      await broadcastPush({
        title: `${newlyAdded.length} New Opportunity${newlyAdded.length > 1 ? 'ies' : ''} Found!`,
        body: `${first.title} — ${first.organization}${newlyAdded.length > 1 ? ` (+${newlyAdded.length - 1} more)` : ''}`,
        category: first.category || 'system',
        url: `/#${first.category || 'opportunities'}`,
        oppId: first.id,
      });
    }

    return log;
  } finally {
    isScraping = false;
  }
}

module.exports = {
  getOpportunities,
  saveOpportunities,
  getCustomSources,
  addCustomSource,
  removeCustomSource,
  getLastScrapeLog,
  scrapeCustomUrl,
  mergeOpportunities,
  runFullScrape,
};
