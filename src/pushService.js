'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpush = require('web-push');

const os = require('os');
const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'opportunity-lens-data')
  : path.join(__dirname, '..', 'data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
const SUBS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const NOTIF_FILE = path.join(DATA_DIR, 'notifications.json');

let vapidKeys = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function initPushService() {
  ensureDataDir();

  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidKeys = {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  } else if (fs.existsSync(VAPID_FILE)) {
    vapidKeys = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
  } else {
    vapidKeys = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeys, null, 2), 'utf8');
  }

  const subject = process.env.VAPID_SUBJECT || 'mailto:debnilpal@opportunitylens.app';
  webpush.setVapidDetails(subject, vapidKeys.publicKey, vapidKeys.privateKey);
  return vapidKeys;
}

function getPublicVapidKey() {
  if (!vapidKeys) initPushService();
  return vapidKeys.publicKey;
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

function getSubscriptions() {
  return readJson(SUBS_FILE, []);
}

function saveSubscription(subscription, categories = []) {
  if (!subscription || !subscription.endpoint) {
    throw new Error('Invalid push subscription object.');
  }
  const subs = getSubscriptions();
  const existingIndex = subs.findIndex((s) => s.endpoint === subscription.endpoint);
  const record = {
    endpoint: subscription.endpoint,
    keys: subscription.keys || {},
    categories: Array.isArray(categories) ? categories : [],
    updatedAt: new Date().toISOString(),
  };
  if (existingIndex >= 0) {
    subs[existingIndex] = record;
  } else {
    subs.push(record);
  }
  writeJson(SUBS_FILE, subs);
  return record;
}

function removeSubscription(endpoint) {
  if (!endpoint) return false;
  const subs = getSubscriptions();
  const filtered = subs.filter((s) => s.endpoint !== endpoint);
  writeJson(SUBS_FILE, filtered);
  return filtered.length !== subs.length;
}

function getNotifications(limit = 40) {
  const list = readJson(NOTIF_FILE, []);
  return list.slice(0, limit);
}

function recordNotification({ title, body, category = 'system', url = '/', oppId = null }) {
  const list = readJson(NOTIF_FILE, []);
  const item = {
    id: crypto.randomUUID(),
    title: String(title || 'Opportunity Lens Alert').slice(0, 140),
    body: String(body || '').slice(0, 320),
    category,
    url,
    oppId,
    read: false,
    createdAt: new Date().toISOString(),
  };
  list.unshift(item);
  writeJson(NOTIF_FILE, list.slice(0, 100));
  return item;
}

function markNotificationsRead(ids = null) {
  const list = readJson(NOTIF_FILE, []);
  const idSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
  for (const n of list) {
    if (!idSet || idSet.has(n.id)) {
      n.read = true;
    }
  }
  writeJson(NOTIF_FILE, list);
  return list.filter((n) => !n.read).length;
}

async function broadcastPush({ title, body, category = 'system', url = '/', oppId = null }) {
  if (!vapidKeys) initPushService();
  const notif = recordNotification({ title, body, category, url, oppId });

  const subs = getSubscriptions();
  if (subs.length === 0) {
    return { delivered: 0, total: 0, notification: notif };
  }

  const payload = JSON.stringify({
    id: notif.id,
    title: notif.title,
    body: notif.body,
    category: notif.category,
    url: notif.url,
    icon: '/images/icon-192.png',
    badge: '/images/icon-192.png',
    timestamp: Date.now(),
  });

  let delivered = 0;
  const expiredEndpoints = [];

  await Promise.allSettled(
    subs.map(async (sub) => {
      if (
        Array.isArray(sub.categories) &&
        sub.categories.length > 0 &&
        category !== 'system' &&
        !sub.categories.includes(category)
      ) {
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: 86400 }
        );
        delivered += 1;
      } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.length > 0) {
    const remaining = subs.filter((s) => !expiredEndpoints.includes(s.endpoint));
    writeJson(SUBS_FILE, remaining);
  }

  return { delivered, total: subs.length, notification: notif };
}

module.exports = {
  initPushService,
  getPublicVapidKey,
  getSubscriptions,
  saveSubscription,
  removeSubscription,
  getNotifications,
  recordNotification,
  markNotificationsRead,
  broadcastPush,
};
