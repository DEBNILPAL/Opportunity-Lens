# Opportunity Lens

**Never miss a scholarship, fellowship, research internship, tech job, higher studies admission, or competitive exam again.**

**Opportunity Lens** is a full-stack, installable **Progressive Web App (PWA)** powered by **live web scraping**, **Google Gemini AI**, and **native Web Push notifications** — designed for students, researchers, and tech professionals.

> Built & Created by **Debnil Pal**

---

## Features

### 1. Unified Daily Opportunities Hub
- Filterable sections for **Scholarships**, **Fellowships**, **Research Internships**, **Company Jobs**, **Higher Studies**, **Exams & Alerts**, and **Saved Bookmarks**.
- Instant keyword search, region filter (**India Only** vs. **International / Remote**), deadline urgency badges (`days left`), funding/stipend info, eligibility preview, and direct official links.

### 2. Dedicated **India Opportunities** Section
- Covers **IITs** (Bombay, Madras, Delhi, Kanpur SURGE, Kharagpur, Roorkee SPARK), **NITs** (Trichy, Surathkal, Warangal), **IISc Bengaluru**, **ISI** (Kolkata & Delhi), **IISERs**, **PM Internship Scheme (MCA)**, **NITI Aayog**, **MeitY Digital India Internship**, **ISRO & DRDO**, **PMRF**, **INSPIRE-SHE**, **IASc–INSA–NASI**, **CSIR-JRF**, **COAP**, **GATE**, and India tech jobs.
- Sub-filter pills: `All India`, `IITs & NITs`, `IISc, ISI & IISERs`, `Govt & PM Internship`, `Summer / Winter Research`, `Jobs, Fellowships & Exams`.

### 3. Dedicated **Asia Opportunities** Section
- Covers top funded programs across **Singapore** (NUS, NTU, A\*STAR SIPGA), **Japan** (OIST, MEXT, UTokyo), **South Korea** (KAIST, GKS/KGSP), **Hong Kong / China / Taiwan** (HKPFS, CSC, Academia Sinica TIGP), and **UAE / Saudi Arabia** (MBZUAI, KAUST VSRP).

### 4. Official **Cold Mailing Directory**
- Search official university departments, research labs, and company recruiting emails by **institute name**, **company name**, or keyword.
- Filter by **type** (`Professors / Labs` vs. `Companies`) and **region** (`India`, `Asia`, `Global`).
- Sort by **interest domain** (`Machine Learning / AI`, `Web Development`, `Data Science / Statistics`, `Systems / Cloud`, `Software Engineering`, `Cybersecurity`, `Robotics / Hardware`, `Quantum / Physics`, `Bioinformatics / Biotech`).
- **One-click Copy Email**, **Official Faculty / Careers Directory** link, **AI Cold Email Composer** (Research Internship / Company Job / MS-PhD) with `mailto:` support, and private browser-saved **Add Contact** form.

### 5. Live Web Scraping Engine
- Scheduled & on-demand scraping from public APIs (**Remotive**, **Arbeitnow**, **ReliefWeb**) with automatic deduplication.
- **Custom Website / RSS Scraper** (`cheerio`) inside the **Smart Scraper & AI Control Center** to watch any university, fellowship, or careers URL.
- Protected against SSRF attacks (blocks private, loopback, link-local, and non-HTTP/HTTPS targets).
- Persists all opportunities in `data/opportunities.json`.

### 6. Google Gemini AI Integration (`.env` Powered)
- Uses the official `@google/genai` SDK (`gemini-3-flash-preview` by default).
- **Private Profile Customization** (`localStorage`): Education, major, year/experience, GPA, target regions, skills, interests, and goals.
- **AI Summarizer**: Clean bullet-point summaries covering *Qualifications & Eligibility*, *Key Details*, *Application Procedure*, *Important Deadlines & Tips*, and *Personalized Fit Check*.
- **AI Sort for Me**: Ranks opportunities by personalized match score with concise explanations.
- **AI Application Tools**: Generates **SOP Outlines**, **Cover Letters**, **Cold Emails**, **Daily AI Digests**, and a floating **Ask AI** chat assistant.
- Gracefully falls back to structured rule-based output if no API key is configured.

### 7. Installable PWA & Native Push Notifications
- Installable on **Android**, **iOS**, **Windows**, and **macOS** via the **Install App** button (`manifest.json` + `sw.js`).
- **Facebook / WhatsApp-style Notification Bell** with unread count badge, mark-all-read, alert sound chime toggle, **Test Alert**, and **Enable Push** (auto-generated VAPID keys via `web-push`).

### 8. SEO, Privacy & Security
- Full SEO meta tags, Open Graph, Twitter Cards, canonical URLs, JSON-LD `WebApplication` schema, `robots.txt`, and hidden `sitemap.xml` (not shown in the visible navigation menu).
- Visible **Privacy Policy** page (`privacy.html`).
- `helmet` security headers with Content Security Policy (CSP), `express-rate-limit` on API/AI/scrape endpoints, HTML escaping to prevent XSS, and strict `403` blocking on `/.env`, `/src`, `/data`, and `/server.js`.

---

## Quick Start

### Prerequisites
- **Node.js** `>= 18.0.0` (tested on Node v24)
- Optional: A [Google Gemini API Key](https://aistudio.google.com/app/apikey)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (`.env`)
Copy `.env.example` to `.env` (or edit the existing `.env` file) and add your key:

```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3-flash-preview
PORT=3000
NODE_ENV=development
SITE_URL=http://localhost:3000
SCRAPE_INTERVAL_MINUTES=60
VAPID_SUBJECT=mailto:you@example.com
```

> Never commit your `.env` file or share your `GEMINI_API_KEY`. It is already ignored via `.gitignore` and blocked from HTTP access by the server.

### 3. Run the App
```bash
npm start
```
Then open **`http://localhost:3000`** in your browser.

### Additional Scripts
| Command | Description |
| --- | --- |
| `npm start` | Start production Express server + scheduled scraper |
| `npm run dev` | Start server with auto-reload (`node --watch`) |
| `npm run scrape` | Run a one-time manual live scrape from the terminal |

---

## Project Structure

```text
Opportunity Lens/
├── server.js              # Express server, security middleware, REST API & scheduler
├── index.html             # Main PWA hub (Hero, India, Asia, All Feeds, Cold Mail, Scraper/AI)
├── about.html             # About Opportunity Lens & Creator (Debnil Pal)
├── privacy.html           # Privacy Policy page
├── manifest.json          # PWA Web App Manifest
├── sw.js                  # Service Worker (offline cache + Web Push notifications)
├── sitemap.xml            # Hidden XML sitemap for search engines
├── robots.txt             # Search engine crawler rules
├── .env.example           # Environment variable template
├── css/
│   ├── bootstrap.css
│   ├── font-awesome.min.css
│   ├── style.css          # Core preserved design system
│   ├── responsive.css
│   └── custom-ol.css      # Opportunity Lens layout, cards, Cold Mail & contrast layer
├── js/
│   ├── jquery-3.4.1.min.js
│   ├── bootstrap.js
│   └── app.js             # Frontend logic, filters, AI UX, push alerts & safe DOM rendering
├── images/
│   ├── favicon.png
│   ├── icon-192.png
│   └── icon-512.png
├── src/
│   ├── seedData.js        # Curated India, Asia & Global flagship opportunities
│   ├── contactsData.js    # Official Cold Mailing Directory dataset
│   ├── scraper.js         # Live API/RSS/HTML scraper + deduplication + watchlist
│   ├── aiService.js       # Google Gemini AI (@google/genai) wrapper + fallbacks
│   ├── pushService.js     # Web Push VAPID key & subscription manager
│   └── security.js        # SSRF protection, URL validation & input sanitization
└── data/                  # Runtime JSON store (auto-created; private files gitignored)
```

---

## Key API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Server status, AI config state & opportunity counts |
| `GET` | `/api/opportunities` | Filterable list (`?category=&region=&q=`) |
| `GET` | `/api/opportunities/:id` | Single opportunity details |
| `GET` | `/api/contacts` | Cold mailing directory (`?q=&type=&region=&interest=`) |
| `GET` | `/api/scrape/status` | Last scrape log & custom watched sources |
| `POST` | `/api/scrape/run` | Trigger a full live scrape immediately |
| `POST` | `/api/scrape/custom` | SSRF-safe custom URL/RSS scrape & watch |
| `DELETE` | `/api/scrape/sources/:id` | Remove a custom watched URL |
| `POST` | `/api/ai/summarize` | AI bullet-point summary for an opportunity |
| `POST` | `/api/ai/match` | AI personalized ranking for user profile |
| `POST` | `/api/ai/draft` | Generate SOP / Cover Letter / Cold Email outline |
| `POST` | `/api/ai/cold-email` | Draft tailored cold email for a directory contact |
| `POST` | `/api/ai/digest` | Daily AI briefing |
| `POST` | `/api/ai/ask` | Conversational AI assistant Q&A |
| `GET` | `/api/push/public-key` | Public VAPID key for Web Push subscription |
| `POST` | `/api/push/subscribe` | Save browser push subscription |
| `POST` | `/api/push/test` | Send a test notification alert |
| `GET` | `/api/notifications` | Fetch in-app notification feed |
| `POST` | `/api/notifications/read` | Mark notifications as read |

---

## Deployment Checklist

1. Set `NODE_ENV=production` and your real `GEMINI_API_KEY` and `SITE_URL` in host environment variables.
2. Serve over **HTTPS** (required for native Web Push notifications and PWA installation on phones/desktops).
3. Replace `http://localhost:3000` with your live domain in `sitemap.xml`, `robots.txt`, and canonical `<link>` tags in `index.html`, `about.html`, and `privacy.html`.
4. Update your **Portfolio** and **LinkedIn** URLs inside `about.html`.

---

## Author

**Built & Created by Debnil Pal**

## License

MIT License — see `package.json` for details.
