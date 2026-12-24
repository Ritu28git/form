const fs = require('fs');
const path = require('path');

let RedisClient = null;
try {
  ({ Redis: RedisClient } = require('@upstash/redis'));
} catch {
  RedisClient = null;
}

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const BASE_DATA_DIR = IS_VERCEL ? '/tmp/atc-data' : path.join(__dirname, '..', 'data');
const UPLOADS_DIR = IS_VERCEL ? '/tmp/atc-uploads' : path.join(__dirname, '..', 'uploads');
const APPLICATIONS_FILE = path.join(BASE_DATA_DIR, 'applications.json');
const EMAIL_LOGS_FILE = path.join(BASE_DATA_DIR, 'email-logs.json');

const APP_KEY_PREFIX = 'atc:app:';
const EMAIL_LOGS_KEY = 'atc:email_logs';

let redisInstance = null;

function cleanEnvVal(val, keyName) {
  let s = String(val || '').trim();
  if (keyName && s.startsWith(`${keyName}=`)) {
    s = s.slice(keyName.length + 1).trim();
  }
  return s.replace(/^["']|["']$/g, '').trim();
}

function getRedis() {
  if (redisInstance) return redisInstance;
  const url =
    cleanEnvVal(process.env.REDIS_REST_URL, 'REDIS_REST_URL') ||
    cleanEnvVal(process.env.KV_REST_API_URL, 'KV_REST_API_URL') ||
    cleanEnvVal(process.env.UPSTASH_REDIS_REST_URL, 'UPSTASH_REDIS_REST_URL');
  const token =
    cleanEnvVal(process.env.REDIS_REST_TOKEN, 'REDIS_REST_TOKEN') ||
    cleanEnvVal(process.env.KV_REST_API_TOKEN, 'KV_REST_API_TOKEN') ||
    cleanEnvVal(process.env.UPSTASH_REDIS_REST_TOKEN, 'UPSTASH_REDIS_REST_TOKEN');
  if (RedisClient && url && token) {
    redisInstance = new RedisClient({ url, token });
    return redisInstance;
  }
  return null;
}

function isPersistentStorageConfigured() {
  return Boolean(getRedis()) || !IS_VERCEL;
}

function ensureDirectories() {
  if (getRedis()) return;
  if (!fs.existsSync(BASE_DATA_DIR)) {
    fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(APPLICATIONS_FILE)) {
    fs.writeFileSync(APPLICATIONS_FILE, '[]', 'utf8');
  }
  if (!fs.existsSync(EMAIL_LOGS_FILE)) {
    fs.writeFileSync(EMAIL_LOGS_FILE, '[]', 'utf8');
  }
}

function readJsonArray(filePath) {
  ensureDirectories();
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(filePath, data) {
  ensureDirectories();
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

async function getApplicationById(id) {
  const redis = getRedis();
  if (redis) {
    const data = await redis.get(`${APP_KEY_PREFIX}${id}`);
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  }
  const apps = readJsonArray(APPLICATIONS_FILE);
  return apps.find((app) => app.id === id) || null;
}

async function createApplication(record) {
  const redis = getRedis();
  if (redis) {
    await redis.set(`${APP_KEY_PREFIX}${record.id}`, record);
    return record;
  }
  const apps = readJsonArray(APPLICATIONS_FILE);
  apps.unshift(record);
  writeJsonArray(APPLICATIONS_FILE, apps);
  return record;
}

async function updateApplication(id, updater) {
  const redis = getRedis();
  if (redis) {
    const existing = await getApplicationById(id);
    if (!existing) return null;
    const updated = typeof updater === 'function' ? updater(existing) : { ...existing, ...updater };
    await redis.set(`${APP_KEY_PREFIX}${id}`, updated);
    return updated;
  }

  const apps = readJsonArray(APPLICATIONS_FILE);
  const index = apps.findIndex((app) => app.id === id);
  if (index === -1) return null;

  const updated = typeof updater === 'function' ? updater(apps[index]) : { ...apps[index], ...updater };
  apps[index] = updated;
  writeJsonArray(APPLICATIONS_FILE, apps);
  return updated;
}

async function getEmailLogs() {
  const redis = getRedis();
  if (redis) {
    const items = await redis.lrange(EMAIL_LOGS_KEY, 0, 99);
    return (items || []).map((item) => (typeof item === 'string' ? JSON.parse(item) : item));
  }
  return readJsonArray(EMAIL_LOGS_FILE);
}

async function appendEmailLog(entry) {
  const record = {
    id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };

  const redis = getRedis();
  if (redis) {
    await redis.lpush(EMAIL_LOGS_KEY, record);
    await redis.ltrim(EMAIL_LOGS_KEY, 0, 99);
    return;
  }

  const logs = readJsonArray(EMAIL_LOGS_FILE);
  logs.unshift(record);
  writeJsonArray(EMAIL_LOGS_FILE, logs.slice(0, 100));
}

module.exports = {
  UPLOADS_DIR,
  IS_VERCEL,
  isPersistentStorageConfigured,
  ensureDirectories,
  getApplicationById,
  createApplication,
  updateApplication,
  getEmailLogs,
  appendEmailLog,
};