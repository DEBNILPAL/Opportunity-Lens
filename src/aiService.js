'use strict';

const { GoogleGenAI } = require('@google/genai');

function getApiKey() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'your_gemini_api_key_here') return null;
  return key;
}

function getModel() {
  return (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
}

function isAiConfigured() {
  return Boolean(getApiKey());
}

function getClient() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

function formatProfileBlock(profile) {
  if (!profile) return 'No user profile provided.';
  const lines = [];
  if (profile.name) lines.push(`Name: ${profile.name}`);
  if (profile.educationLevel) lines.push(`Education: ${profile.educationLevel}`);
  if (profile.major) lines.push(`Major / Field: ${profile.major}`);
  if (profile.yearOrExperience) lines.push(`Year / Experience: ${profile.yearOrExperience}`);
  if (profile.gpa) lines.push(`GPA / Score: ${profile.gpa}`);
  if (profile.country) lines.push(`Current Country: ${profile.country}`);
  if (profile.preferredRegions && profile.preferredRegions.length) {
    lines.push(`Target Regions: ${profile.preferredRegions.join(', ')}`);
  }
  if (profile.skills && profile.skills.length) {
    lines.push(`Skills: ${profile.skills.join(', ')}`);
  }
  if (profile.interests && profile.interests.length) {
    lines.push(`Interests: ${profile.interests.join(', ')}`);
  }
  if (profile.goals) lines.push(`Goals: ${profile.goals}`);
  return lines.length ? lines.join('\n') : 'No user profile details provided.';
}

async function callGemini(prompt) {
  const ai = getClient();
  if (!ai) {
    return null;
  }
  const response = await ai.models.generateContent({
    model: getModel(),
    contents: prompt,
  });
  return response && response.text ? response.text.trim() : '';
}

function buildFallbackSummary(opp, profile) {
  const steps = Array.isArray(opp.applicationSteps) && opp.applicationSteps.length
    ? opp.applicationSteps
    : [
        'Open the official application portal using the source link below.',
        'Prepare an updated CV/resume, academic transcripts, and statement of purpose.',
        'Submit all documents well before the deadline and confirm receipt by email.',
      ];

  const fitNotes = [];
  if (profile && profile.skills && profile.skills.length) {
    const oppText = `${opp.title} ${opp.description} ${(opp.tags || []).join(' ')}`.toLowerCase();
    const matched = profile.skills.filter((s) => oppText.includes(s.toLowerCase()));
    if (matched.length) {
      fitNotes.push(`Matches your skills: ${matched.join(', ')}.`);
    }
  }
  if (profile && profile.preferredRegions && profile.preferredRegions.length) {
    const regionMatch = profile.preferredRegions.some((r) =>
      `${opp.region} ${opp.location}`.toLowerCase().includes(r.toLowerCase())
    );
    if (regionMatch) {
      fitNotes.push(`Aligns with your preferred region (${opp.region}).`);
    }
  }
  if (fitNotes.length === 0) {
    fitNotes.push('Complete your profile to receive sharper AI eligibility checks.');
  }

  return [
    '### Qualifications & Eligibility',
    `- ${opp.qualifications || 'Check the official listing for exact degree, grade, and experience criteria.'}`,
    '',
    '### Key Details',
    `- **Organization:** ${opp.organization || 'Not specified'}`,
    `- **Category:** ${opp.category || 'Opportunity'}`,
    `- **Location / Region:** ${opp.location || opp.region || 'Global'}`,
    `- **Funding / Compensation:** ${opp.funding || 'Refer to official page'}`,
    `- **Last Date / Deadline:** ${opp.deadlineLabel || opp.deadline || 'Rolling / Verify on portal'}`,
    '',
    '### Application Procedure',
    ...steps.map((s) => `- ${s}`),
    '',
    '### Personalized Fit Check',
    ...fitNotes.map((n) => `- ${n}`),
  ].join('\n');
}

async function summarizeOpportunity(opp, profile) {
  const prompt = `You are Opportunity Lens AI, an expert academic & career advisor.
Summarize the following opportunity cleanly in Markdown using ONLY bullet points under these exact section headings:
### Qualifications & Eligibility
### Key Details
### Application Procedure
### Important Deadlines & Tips
### Personalized Fit Check

Keep every bullet crisp, actionable, and honest (never fabricate dates or stipends that are missing).

Opportunity:
Title: ${opp.title}
Organization: ${opp.organization}
Category: ${opp.category}
Region: ${opp.region}
Location: ${opp.location}
Deadline: ${opp.deadlineLabel || opp.deadline}
Funding/Compensation: ${opp.funding}
Qualifications: ${opp.qualifications}
Description: ${opp.description}
Tags: ${(opp.tags || []).join(', ')}
URL: ${opp.url}

User Profile:
${formatProfileBlock(profile)}`;

  if (!isAiConfigured()) {
    return {
      aiMode: 'fallback',
      summary: buildFallbackSummary(opp, profile),
      notice: 'Add your GEMINI_API_KEY inside .env to unlock live Gemini AI summaries.',
    };
  }

  try {
    const text = await callGemini(prompt);
    return {
      aiMode: 'gemini',
      model: getModel(),
      summary: text || buildFallbackSummary(opp, profile),
    };
  } catch (err) {
    return {
      aiMode: 'fallback',
      summary: buildFallbackSummary(opp, profile),
      notice: `Gemini call failed (${err.message || 'error'}). Showing structured fallback summary.`,
    };
  }
}

function scoreOpportunityLocally(opp, profile) {
  let score = 45;
  const reasons = [];
  const haystack = [
    opp.title,
    opp.organization,
    opp.category,
    opp.region,
    opp.location,
    opp.qualifications,
    opp.description,
    (opp.tags || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  if (profile.categories && profile.categories.length) {
    if (profile.categories.includes(opp.category)) {
      score += 18;
      reasons.push(`Matches your selected category (${opp.category})`);
    }
  }
  if (profile.preferredRegions && profile.preferredRegions.length) {
    if (profile.preferredRegions.some((r) => haystack.includes(r.toLowerCase()))) {
      score += 12;
      reasons.push(`In preferred region (${opp.region})`);
    }
  }
  if (profile.skills && profile.skills.length) {
    const matched = profile.skills.filter((s) => haystack.includes(s.toLowerCase()));
    if (matched.length) {
      score += Math.min(20, matched.length * 7);
      reasons.push(`Skills: ${matched.slice(0, 3).join(', ')}`);
    }
  }
  if (profile.interests && profile.interests.length) {
    const matched = profile.interests.filter((i) => haystack.includes(i.toLowerCase()));
    if (matched.length) {
      score += Math.min(12, matched.length * 5);
      reasons.push(`Interest: ${matched.slice(0, 2).join(', ')}`);
    }
  }
  if (profile.major && haystack.includes(profile.major.toLowerCase().split(' ')[0])) {
    score += 8;
    reasons.push(`Relevant to ${profile.major}`);
  }
  if (opp.featured) score += 4;

  return {
    id: opp.id,
    score: Math.max(10, Math.min(99, score)),
    reason: reasons.length ? reasons.slice(0, 2).join(' · ') : 'General match based on active listing',
  };
}

async function matchOpportunities(opportunities, profile) {
  const candidates = opportunities.slice(0, 40);
  const localScores = candidates.map((o) => scoreOpportunityLocally(o, profile));

  if (!isAiConfigured()) {
    return {
      aiMode: 'fallback',
      matches: localScores.sort((a, b) => b.score - a.score),
      notice: 'Add GEMINI_API_KEY inside .env for deep Gemini semantic matching.',
    };
  }

  const compact = candidates.map((o) => ({
    id: o.id,
    title: o.title,
    org: o.organization,
    cat: o.category,
    region: o.region,
    qual: (o.qualifications || '').slice(0, 120),
    tags: (o.tags || []).slice(0, 5),
  }));

  const prompt = `You are Opportunity Lens AI matcher.
Score each opportunity below from 0 to 100 for how well it fits the user profile, and provide a concise 1-sentence reason (max 15 words).
Return ONLY valid JSON array with no markdown fences, matching this schema:
[{"id":"...","score":88,"reason":"..."}]

User Profile:
${formatProfileBlock(profile)}

Opportunities:
${JSON.stringify(compact)}`;

  try {
    const raw = await callGemini(prompt);
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) {
      const validIds = new Set(candidates.map((c) => c.id));
      const normalized = parsed
        .filter((x) => x && validIds.has(x.id))
        .map((x) => ({
          id: x.id,
          score: Math.max(0, Math.min(100, Math.round(Number(x.score) || 50))),
          reason: String(x.reason || '').slice(0, 140),
        }))
        .sort((a, b) => b.score - a.score);

      if (normalized.length > 0) {
        return {
          aiMode: 'gemini',
          model: getModel(),
          matches: normalized,
        };
      }
    }
  } catch {
    // fall through to local deterministic scoring
  }

  return {
    aiMode: 'fallback',
    matches: localScores.sort((a, b) => b.score - a.score),
    notice: 'Used smart rule-based ranking as fallback.',
  };
}

async function generateApplicationDraft(opp, profile, docType = 'sop') {
  const label = docType === 'email' ? 'Cold Outreach Email to Professor / Recruiter' : docType === 'cover' ? 'Cover Letter' : 'Statement of Purpose (SOP) Outline';

  if (!isAiConfigured()) {
    return {
      aiMode: 'fallback',
      draft: [
        `### ${label} — ${opp.title}`,
        `- **Hook:** State your specific motivation for applying to ${opp.organization}.`,
        `- **Background:** Highlight your degree (${profile.educationLevel || 'Your Degree'}) in ${profile.major || 'your field'}.`,
        `- **Relevant Skills:** Connect ${(profile.skills || []).join(', ') || 'your core technical & research skills'} directly to the opportunity.`,
        `- **Impact & Goals:** Explain how this aligns with: ${profile.goals || 'your long-term academic and career goals'}.`,
        `- **Closing:** Thank the committee/team and mention your attached CV and transcripts.`,
        '',
        '*Tip: Add GEMINI_API_KEY in `.env` to generate a full customized draft automatically.*',
      ].join('\n'),
      notice: 'Add GEMINI_API_KEY inside .env for full Gemini-written drafts.',
    };
  }

  const prompt = `Write a crisp, persuasive, ready-to-customize ${label} for the following opportunity and applicant profile. Use clear Markdown structure and placeholders like [Specific Project Name] only where user input is truly needed. Do not fabricate fake awards or publications.

Opportunity: ${opp.title} at ${opp.organization} (${opp.category}, ${opp.location})
Qualifications: ${opp.qualifications}
Description: ${opp.description}

Applicant Profile:
${formatProfileBlock(profile)}`;

  try {
    const text = await callGemini(prompt);
    return { aiMode: 'gemini', model: getModel(), draft: text };
  } catch (err) {
    return {
      aiMode: 'fallback',
      draft: `Could not reach Gemini (${err.message}). Please verify GEMINI_API_KEY in .env.`,
    };
  }
}

async function generateDailyDigest(opportunities, profile) {
  const top = opportunities.slice(0, 12);
  if (!isAiConfigured()) {
    const counts = opportunities.reduce((acc, o) => {
      acc[o.category] = (acc[o.category] || 0) + 1;
      return acc;
    }, {});
    const summaryLines = Object.entries(counts)
      .map(([k, v]) => `- **${k}:** ${v} active listings`)
      .join('\n');
    return {
      aiMode: 'fallback',
      digest: [
        '### Daily Opportunity Snapshot',
        summaryLines,
        '',
        '### Top Opportunities to Review Today',
        ...top.slice(0, 5).map((o) => `- **${o.title}** (${o.organization}) — Deadline: ${o.deadlineLabel || o.deadline}`),
        '',
        '*Add GEMINI_API_KEY inside `.env` for a personalized AI briefing.*',
      ].join('\n'),
    };
  }

  const prompt = `Create a short, energizing Daily Digest in Markdown bullet points (under 220 words) highlighting the top opportunities and urgent deadlines for this user. Include an Action Plan with 3 quick next steps.

User Profile:
${formatProfileBlock(profile)}

Opportunities:
${top.map((o) => `- [${o.category}] ${o.title} | ${o.organization} | ${o.region} | Deadline: ${o.deadlineLabel || o.deadline}`).join('\n')}`;

  try {
    const text = await callGemini(prompt);
    return { aiMode: 'gemini', model: getModel(), digest: text };
  } catch (err) {
    return { aiMode: 'fallback', digest: `Unable to generate AI digest right now (${err.message}).` };
  }
}

async function askAssistant(question, opportunities, profile) {
  const top = opportunities.slice(0, 20);
  if (!isAiConfigured()) {
    return {
      aiMode: 'fallback',
      answer: `I received your question: "${question}". Currently tracking ${opportunities.length} opportunities across Scholarships, Fellowships, Research Internships, Company Jobs, Higher Studies, and Exams. To enable full conversational Gemini AI Q&A, add your \`GEMINI_API_KEY\` inside the \`.env\` file and restart the server.`,
    };
  }

  const prompt = `You are Opportunity Lens AI, built by Debnil Pal. Answer the user's question clearly, concisely, and practically using Markdown bullet points where helpful. Reference specific opportunities from the provided live list when relevant.

User Profile:
${formatProfileBlock(profile)}

Live Tracked Opportunities (sample of ${top.length}):
${top.map((o) => `- [${o.category}] ${o.title} | ${o.organization} | ${o.region} | Deadline: ${o.deadlineLabel || o.deadline} | Funding: ${o.funding}`).join('\n')}

User Question: ${question}`;

  try {
    const text = await callGemini(prompt);
    return { aiMode: 'gemini', model: getModel(), answer: text };
  } catch (err) {
    return {
      aiMode: 'fallback',
      answer: `Gemini API returned an error (${err.message}). Please double-check your GEMINI_API_KEY in .env.`,
    };
  }
}

async function generateColdEmailForContact(contact, profile, purpose = 'internship') {
  const goalText = purpose === 'job' ? 'Full-Time Software / Engineering Role' : purpose === 'phd' ? 'MS / PhD Research Position' : 'Summer / Winter Research Internship';
  if (!isAiConfigured()) {
    const interests = (contact.interests || []).slice(0, 3).join(', ') || 'AI, Web Dev & Research';
    const userSkills = (profile.skills || []).join(', ') || 'Python, Web Development, Data Structures & Research';
    return {
      aiMode: 'fallback',
      subject: `Inquiry: ${goalText} Opportunity — ${profile.name || 'Motivated Applicant'} (${profile.major || 'CS/STEM'})`,
      email: [
        `Dear ${contact.type === 'professor' ? `Professor / Lab Team at ${contact.organization}` : `${contact.organization} Recruiting Team`},`,
        '',
        `I hope this message finds you well. My name is ${profile.name || '[Your Name]'}, currently pursuing ${profile.educationLevel || '[Your Degree]'} in ${profile.major || '[Your Major]'} (${profile.yearOrExperience || '[Year/Experience]'}). I am reaching out to express my strong interest in a ${goalText.toLowerCase()} aligned with ${interests}.`,
        '',
        `Key highlights from my background:`,
        `- Technical Skills: ${userSkills}`,
        `- Relevant Interests: ${(profile.interests || []).join(', ') || interests}`,
        `- Goal: ${profile.goals || `Contribute meaningfully to ongoing work at ${contact.organization}.`}`,
        '',
        `I have attached my CV and would be grateful for the opportunity to discuss any open projects or upcoming positions. Thank you very much for your time and consideration.`,
        '',
        `Warm regards,`,
        `${profile.name || '[Your Name]'}`,
        `[Phone | GitHub | LinkedIn | Portfolio]`,
        '',
        `*(Tip: Add GEMINI_API_KEY inside .env to generate deeply tailored Gemini AI cold emails.)*`,
      ].join('\n'),
    };
  }

  const prompt = `Write a concise, respectful, high-response-rate cold email (under 170 words) to the following ${contact.type === 'professor' ? 'university professor / research lab' : 'company recruiting team'} asking about a ${goalText}.
Include a crisp Subject line on the very first line starting with "Subject: ".
Do not invent fake publications, awards, or metrics. Use clean placeholders like [Project Title] only where needed.

Target Contact:
Name: ${contact.name}
Organization: ${contact.organization}
Region: ${contact.region} (${contact.location})
Focus Areas: ${(contact.interests || []).join(', ')}
Note: ${contact.note || ''}

Sender Profile:
${formatProfileBlock(profile)}`;

  try {
    const text = await callGemini(prompt);
    const lines = text.split('\n');
    const subjectLine = lines[0] && /^subject:/i.test(lines[0]) ? lines[0].replace(/^subject:\s*/i, '').trim() : `Inquiry: ${goalText} at ${contact.organization}`;
    const body = lines[0] && /^subject:/i.test(lines[0]) ? lines.slice(1).join('\n').trim() : text;
    return { aiMode: 'gemini', model: getModel(), subject: subjectLine, email: body };
  } catch (err) {
    return {
      aiMode: 'fallback',
      subject: `Inquiry: ${goalText} at ${contact.organization}`,
      email: `Could not reach Gemini (${err.message}). Please check GEMINI_API_KEY in .env.`,
    };
  }
}

module.exports = {
  isAiConfigured,
  getModel,
  summarizeOpportunity,
  matchOpportunities,
  generateApplicationDraft,
  generateDailyDigest,
  askAssistant,
  generateColdEmailForContact,
};
