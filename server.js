'use strict';

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const {
  validateSafeExternalUrl,
  sanitizeText,
  sanitizeProfile,
} = require('./src/security');
const {
  getOpportunities,
  saveOpportunities,
  getCustomSources,
  addCustomSource,
  removeCustomSource,
  getLastScrapeLog,
  scrapeCustomUrl,
  mergeOpportunities,
  runFullScrape,
} = require('./src/scraper');
const {
  initPushService,
  getPublicVapidKey,
  saveSubscription,
  removeSubscription,
  getNotifications,
  markNotificationsRead,
  broadcastPush,
} = require('./src/pushService');
const aiService = require('./src/aiService');
const { buildColdMailingContacts } = require('./src/contactsData');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;
const SCRAPE_INTERVAL_MINUTES = Math.max(15, parseInt(process.env.SCRAPE_INTERVAL_MINUTES, 10) || 60);

// Initialize Web Push VAPID keys
initPushService();

// Trust proxy when deployed behind reverse proxy (Render, Railway, Nginx, Cloudflare)
app.set('trust proxy', 1);

// Strong security headers via Helmet + strict CSP
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://code.jquery.com',
          'https://cdn.jsdelivr.net',
          'https://stackpath.bootstrapcdn.com',
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://fonts.googleapis.com',
          'https://cdnjs.cloudflare.com',
        ],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

// Parse JSON with strict size limit
app.use(express.json({ limit: '100kb' }));

// Block direct static access to sensitive files and server folders
const BLOCKED_PREFIXES = [
  '/.env',
  '/.git',
  '/src',
  '/data',
  '/node_modules',
  '/package.json',
  '/package-lock.json',
  '/server.js',
];
app.use((req, res, next) => {
  const lowerPath = req.path.toLowerCase();
  if (BLOCKED_PREFIXES.some((p) => lowerPath === p || lowerPath.startsWith(`${p}/`))) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return next();
});

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI rate limit reached. Please wait a few minutes.' },
});

const scrapeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Scrape limit reached. Please wait before running another live scrape.' },
});

app.use('/api', apiLimiter);

// --- HEALTH & CONFIG STATUS ---
app.get('/api/health', (req, res) => {
  const opps = getOpportunities();
  const log = getLastScrapeLog();
  res.json({
    ok: true,
    name: 'Opportunity Lens',
    author: 'Debnil Pal',
    aiConfigured: aiService.isAiConfigured(),
    aiModel: aiService.getModel(),
    totalOpportunities: opps.length,
    lastScrape: log.lastRun,
    scrapeIntervalMinutes: SCRAPE_INTERVAL_MINUTES,
    unreadNotifications: getNotifications(100).filter((n) => !n.read).length,
  });
});

// --- OPPORTUNITIES API ---
app.get('/api/opportunities', (req, res) => {
  let items = getOpportunities();
  const category = sanitizeText(req.query.category || '', 40).toLowerCase();
  const region = sanitizeText(req.query.region || '', 40).toLowerCase();
  const q = sanitizeText(req.query.q || '', 120).toLowerCase();

  if (category && category !== 'all') {
    items = items.filter((o) => String(o.category).toLowerCase() === category);
  }
  if (region && region !== 'all') {
    items = items.filter((o) => String(o.region).toLowerCase() === region);
  }
  if (q) {
    items = items.filter((o) => {
      const text = [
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
      return text.includes(q);
    });
  }

  const counts = getOpportunities().reduce((acc, o) => {
    acc.all = (acc.all || 0) + 1;
    acc[o.category] = (acc[o.category] || 0) + 1;
    return acc;
  }, {});

  res.json({
    total: items.length,
    counts,
    lastScrape: getLastScrapeLog().lastRun,
    items,
  });
});

app.get('/api/opportunities/:id', (req, res) => {
  const id = sanitizeText(req.params.id, 80);
  const found = getOpportunities().find((o) => o.id === id);
  if (!found) return res.status(404).json({ error: 'Opportunity not found' });
  return res.json(found);
});

// --- SCRAPER API ---
app.get('/api/scrape/status', (req, res) => {
  res.json({
    ...getLastScrapeLog(),
    intervalMinutes: SCRAPE_INTERVAL_MINUTES,
    customSources: getCustomSources(),
  });
});

app.post('/api/scrape/run', scrapeLimiter, async (req, res) => {
  try {
    const result = await runFullScrape({ notify: true });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ error: 'Failed to execute live scrape.' });
  }
});

// Vercel Cron endpoint (daily automated refresh)
app.get('/api/scrape/cron', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized cron request' });
  }
  try {
    const result = await runFullScrape({ notify: true });
    return res.json({ ok: true, result });
  } catch {
    return res.status(500).json({ error: 'Scheduled scrape failed.' });
  }
});

app.post('/api/scrape/custom', scrapeLimiter, async (req, res) => {
  try {
    const { name, url, category = 'scholarships', region = 'International', saveSource = true } = req.body || {};
    const safeUrl = await validateSafeExternalUrl(url);
    const items = await scrapeCustomUrl({
      url: safeUrl,
      name: sanitizeText(name || '', 100),
      category: sanitizeText(category, 40) || 'scholarships',
      region: sanitizeText(region, 40) || 'International',
    });

    if (saveSource) {
      addCustomSource({ name: name || new URL(safeUrl).hostname, url: safeUrl, category, region });
    }

    const existing = getOpportunities();
    const { merged, newlyAdded } = mergeOpportunities(existing, items);
    saveOpportunities(merged.slice(0, 250));

    if (newlyAdded.length > 0) {
      await broadcastPush({
        title: `Custom Scraper Found ${newlyAdded.length} Item${newlyAdded.length > 1 ? 's' : ''}`,
        body: newlyAdded[0].title,
        category: newlyAdded[0].category,
        url: `/#${newlyAdded[0].category}`,
        oppId: newlyAdded[0].id,
      });
    }

    res.json({
      ok: true,
      fetched: items.length,
      added: newlyAdded.length,
      items: newlyAdded,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Invalid URL or scraping failed.' });
  }
});

app.delete('/api/scrape/sources/:id', (req, res) => {
  const removed = removeCustomSource(sanitizeText(req.params.id, 80));
  res.json({ ok: removed });
});

// --- AI API (Gemini powered via .env) ---
app.post('/api/ai/summarize', aiLimiter, async (req, res) => {
  const { opportunityId, profile } = req.body || {};
  const opp = getOpportunities().find((o) => o.id === sanitizeText(opportunityId, 80));
  if (!opp) return res.status(404).json({ error: 'Opportunity not found.' });
  const result = await aiService.summarizeOpportunity(opp, sanitizeProfile(profile));
  return res.json(result);
});

app.post('/api/ai/match', aiLimiter, async (req, res) => {
  const { profile } = req.body || {};
  const result = await aiService.matchOpportunities(getOpportunities(), sanitizeProfile(profile));
  return res.json(result);
});

app.post('/api/ai/draft', aiLimiter, async (req, res) => {
  const { opportunityId, profile, docType = 'sop' } = req.body || {};
  const opp = getOpportunities().find((o) => o.id === sanitizeText(opportunityId, 80));
  if (!opp) return res.status(404).json({ error: 'Opportunity not found.' });
  const allowed = ['sop', 'cover', 'email'];
  const safeDocType = allowed.includes(docType) ? docType : 'sop';
  const result = await aiService.generateApplicationDraft(opp, sanitizeProfile(profile), safeDocType);
  return res.json(result);
});

app.post('/api/ai/digest', aiLimiter, async (req, res) => {
  const { profile } = req.body || {};
  const result = await aiService.generateDailyDigest(getOpportunities(), sanitizeProfile(profile));
  return res.json(result);
});

app.post('/api/ai/ask', aiLimiter, async (req, res) => {
  const question = sanitizeText((req.body && req.body.question) || '', 500);
  if (!question) return res.status(400).json({ error: 'Please enter a question.' });
  const result = await aiService.askAssistant(question, getOpportunities(), sanitizeProfile(req.body && req.body.profile));
  return res.json(result);
});

// --- COLD MAILING DIRECTORY API ---
app.get('/api/contacts', (req, res) => {
  let contacts = buildColdMailingContacts();
  const q = sanitizeText(req.query.q || '', 120).toLowerCase();
  const type = sanitizeText(req.query.type || 'all', 30).toLowerCase();
  const region = sanitizeText(req.query.region || 'all', 30).toLowerCase();
  const interest = sanitizeText(req.query.interest || 'all', 60).toLowerCase();

  if (type && type !== 'all') {
    contacts = contacts.filter((c) => c.type === type);
  }
  if (region && region !== 'all') {
    contacts = contacts.filter((c) => String(c.region).toLowerCase() === region);
  }
  if (interest && interest !== 'all') {
    contacts = contacts.filter((c) =>
      (c.interests || []).some((i) => i.toLowerCase().includes(interest))
    );
  }
  if (q) {
    contacts = contacts.filter((c) => {
      const hay = [
        c.name,
        c.organization,
        c.location,
        c.email,
        c.role,
        c.note,
        (c.interests || []).join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  // Sort by interest relevance first if an interest is chosen, otherwise India → Asia → Global
  if (interest && interest !== 'all') {
    contacts.sort((a, b) => {
      const ai = (a.interests || []).findIndex((i) => i.toLowerCase().includes(interest));
      const bi = (b.interests || []).findIndex((i) => i.toLowerCase().includes(interest));
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }

  const allInterests = Array.from(
    new Set(buildColdMailingContacts().flatMap((c) => c.interests || []))
  ).sort();

  res.json({
    total: contacts.length,
    interests: allInterests,
    items: contacts,
  });
});

app.post('/api/ai/cold-email', aiLimiter, async (req, res) => {
  const { contactId, customContact, profile, purpose = 'internship' } = req.body || {};
  let contact = null;
  if (contactId) {
    contact = buildColdMailingContacts().find((c) => c.id === sanitizeText(contactId, 80));
  }
  if (!contact && customContact && typeof customContact === 'object') {
    contact = {
      name: sanitizeText(customContact.name || 'Professor / Team', 120),
      organization: sanitizeText(customContact.organization || 'Organization', 120),
      type: customContact.type === 'company' ? 'company' : 'professor',
      region: sanitizeText(customContact.region || 'India', 40),
      location: sanitizeText(customContact.location || '', 80),
      interests: Array.isArray(customContact.interests)
        ? customContact.interests.map((x) => sanitizeText(String(x), 40)).slice(0, 6)
        : [],
      note: sanitizeText(customContact.note || '', 200),
    };
  }
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });
  const allowedPurposes = ['internship', 'job', 'phd'];
  const safePurpose = allowedPurposes.includes(purpose) ? purpose : 'internship';
  const result = await aiService.generateColdEmailForContact(
    contact,
    sanitizeProfile(profile),
    safePurpose
  );
  return res.json(result);
});

// --- NOTIFICATIONS & WEB PUSH API ---
app.get('/api/push/public-key', (req, res) => {
  res.json({ publicKey: getPublicVapidKey() });
});

app.post('/api/push/subscribe', (req, res) => {
  try {
    const { subscription, categories } = req.body || {};
    saveSubscription(subscription, Array.isArray(categories) ? categories : []);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Invalid push subscription.' });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  const endpoint = req.body && req.body.endpoint;
  res.json({ ok: removeSubscription(endpoint) });
});

app.post('/api/push/test', async (req, res) => {
  const result = await broadcastPush({
    title: 'Opportunity Lens Alerts Active!',
    body: 'You will receive instant notifications whenever new scholarships, fellowships, internships, or jobs appear.',
    category: 'system',
    url: '/',
  });
  res.json({ ok: true, ...result });
});

app.get('/api/notifications', (req, res) => {
  const items = getNotifications(40);
  const unread = items.filter((n) => !n.read).length;
  res.json({ unread, items });
});

app.post('/api/notifications/read', (req, res) => {
  const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : null;
  const unread = markNotificationsRead(ids);
  res.json({ ok: true, unread });
});

// --- STATIC FILES (safe public root) ---
app.use(
  express.static(path.join(__dirname), {
    dotfiles: 'deny',
    index: 'index.html',
    extensions: ['html'],
  })
);

// Explicit sitemap.xml and robots.txt headers
app.get('/sitemap.xml', (req, res) => {
  const file = path.join(__dirname, 'sitemap.xml');
  if (fs.existsSync(file)) {
    res.type('application/xml').sendFile(file);
  } else {
    res.status(404).end();
  }
});

app.get('/robots.txt', (req, res) => {
  const file = path.join(__dirname, 'robots.txt');
  if (fs.existsSync(file)) {
    res.type('text/plain').sendFile(file);
  } else {
    res.status(404).end();
  }
});

// Friendly 404 fallback
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  return res.status(404).sendFile(path.join(__dirname, 'index.html'));
});

// Start server + scheduled background scraper only when run directly (not on Vercel serverless)
if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n🚀 Opportunity Lens running at http://localhost:${PORT}`);
    console.log(`👤 Built & Created by Debnil Pal`);
    console.log(`🤖 Gemini AI: ${aiService.isAiConfigured() ? `Configured (${aiService.getModel()})` : 'Not set yet (add GEMINI_API_KEY in .env)'}`);
    console.log(`🕷️  Auto-scrape interval: every ${SCRAPE_INTERVAL_MINUTES} minutes\n`);

    // Kick off background scrape shortly after boot (non-blocking)
    setTimeout(() => {
      runFullScrape({ notify: false }).catch(() => {});
    }, 4000);

    // Schedule recurring live scrapes with push alerts on new opportunities
    setInterval(() => {
      runFullScrape({ notify: true }).catch(() => {});
    }, SCRAPE_INTERVAL_MINUTES * 60 * 1000);
  });
}

module.exports = app;
