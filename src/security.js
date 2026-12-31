'use strict';

const dns = require('dns').promises;
const net = require('net');

/**
 * Check whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, multicast, or otherwise non-public range (SSRF protection).
 */
function isPrivateIp(ip) {
  if (!ip) return true;
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
    if (lower.startsWith('fe80:')) return true; // link-local
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.replace('::ffff:', ''));
    }
    return false;
  }
  return true;
}

/**
 * Validate a user-supplied URL for safe outbound scraping.
 * Only permits http/https and resolves DNS to block private/internal networks.
 */
async function validateSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL is required.');
  }
  if (rawUrl.length > 2048) {
    throw new Error('URL is too long.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are not permitted.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or reserved IP addresses are not permitted.');
    }
    return parsed.toString();
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname.');
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error('Target URL resolves to a restricted network address.');
    }
  }

  return parsed.toString();
}

/**
 * Sanitize plain text input (strip control chars, trim, enforce max length).
 */
function sanitizeText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Sanitize an external URL for safe linking in client UI.
 */
function sanitizeHttpUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const u = new URL(value.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validate and sanitize a user profile object sent to AI endpoints.
 */
function sanitizeProfile(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const listify = (val, maxItems = 12, itemLen = 60) => {
    if (Array.isArray(val)) {
      return val.map((v) => sanitizeText(String(v), itemLen)).filter(Boolean).slice(0, maxItems);
    }
    if (typeof val === 'string') {
      return val.split(',').map((v) => sanitizeText(v, itemLen)).filter(Boolean).slice(0, maxItems);
    }
    return [];
  };

  return {
    name: sanitizeText(raw.name || '', 80),
    educationLevel: sanitizeText(raw.educationLevel || '', 80),
    major: sanitizeText(raw.major || '', 120),
    yearOrExperience: sanitizeText(raw.yearOrExperience || '', 60),
    gpa: sanitizeText(raw.gpa || '', 30),
    country: sanitizeText(raw.country || 'India', 80),
    preferredRegions: listify(raw.preferredRegions, 8, 50),
    skills: listify(raw.skills, 20, 50),
    interests: listify(raw.interests, 15, 60),
    categories: listify(raw.categories, 10, 40),
    goals: sanitizeText(raw.goals || '', 400),
  };
}

/**
 * Escape HTML special characters for server-side safe strings if ever needed.
 */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  isPrivateIp,
  validateSafeExternalUrl,
  sanitizeText,
  sanitizeHttpUrl,
  sanitizeProfile,
  escapeHtml,
};
