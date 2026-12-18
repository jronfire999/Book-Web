// Authentication, sessions, role-based access control, rate limiting, audit log.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { get, run, all, now, J } from './db.mjs';

const scrypt = promisify(crypto.scrypt);
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export async function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = await scrypt(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(key, Buffer.from(hash, 'hex'));
}

// ---- RBAC -----------------------------------------------------------------
export const PERMS = {
  'dashboard.view': 'View the admin dashboard',
  'books.view': 'View all books (incl. drafts)', 'books.write': 'Upload books and edit information / flipbook settings',
  'books.publish': 'Publish / unpublish / archive books', 'books.delete': 'Permanently delete books',
  'library.manage': 'Manage shelves, homepage sections and hero slider',
  'taxonomy.manage': 'Manage categories, collections and series',
  'design.manage': 'Manage branding, themes and homepage design',
  'reader.manage': 'Configure Reader defaults', 'offline.manage': 'Configure offline / PWA / download policy',
  'users.view': 'View users', 'users.moderate': 'Block, suspend and restore accounts',
  'users.roles': 'Change roles and permissions', 'analytics.view': 'View analytics and reports',
  'system.manage': 'Storage, backups, sessions and critical system settings', 'logs.view': 'View activity logs',
  'settings.manage': 'Edit website settings',
};
const ALL = Object.keys(PERMS);
export const ROLES = {
  super_admin: { label: 'Super Admin', perms: ALL },
  admin: { label: 'Admin', perms: ALL.filter((p) => !['users.roles', 'system.manage'].includes(p)) },
  content_manager: { label: 'Content Manager', perms: ['dashboard.view', 'books.view', 'books.write', 'taxonomy.manage'] },
  moderator: { label: 'Moderator', perms: ['dashboard.view', 'users.view', 'users.moderate', 'logs.view'] },
  analyst: { label: 'Analyst', perms: ['dashboard.view', 'analytics.view', 'books.view'] },
  user: { label: 'Reader', perms: [] },
};
export function effectivePerms(user) {
  if (!user) return new Set();
  const base = new Set(ROLES[user.role]?.perms || []);
  const o = J(user.permissions, {});
  if (user.role === 'super_admin') return base;                 // overrides never reduce a Super Admin
  for (const p of o.grant || []) if (PERMS[p]) base.add(p);
  for (const p of o.deny || []) base.delete(p);
  return base;
}
export const isStaff = (u) => !!u && u.role !== 'user';

// ---- sessions -------------------------------------------------------------
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const COOKIE = 'lib_sid';
const DAY = 86400000;
export function createSession(userId, req) {
  const token = crypto.randomBytes(32).toString('hex');
  const u = get('SELECT role FROM users WHERE id=?', userId);
  const ttl = u.role === 'user' ? 30 * DAY : 12 * 3600000; // staff sessions are shorter
  run('INSERT INTO sessions(token_hash,user_id,created_at,expires_at,last_seen,ua,ip) VALUES(?,?,?,?,?,?,?)',
    sha(token), userId, now(), now() + ttl, now(), String(req.headers['user-agent'] || '').slice(0, 200), clientIp(req));
  return { token, ttl };
}
export function cookieHeader(token, ttl, secure) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ttl / 1000)}${secure ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
export function sessionUser(req) {
  const t = parseCookies(req)[COOKIE];
  if (!t) return null;
  const s = get('SELECT * FROM sessions WHERE token_hash=?', sha(t));
  if (!s || s.expires_at < now()) return null;
  const u = get('SELECT * FROM users WHERE id=?', s.user_id);
  if (!u || u.status !== 'active') return null;     // blocked/suspended users lose access immediately
  if (now() - s.last_seen > 60000) run('UPDATE sessions SET last_seen=? WHERE token_hash=?', now(), s.token_hash);
  u._session = s.token_hash;
  return u;
}
export const destroySession = (req) => { const t = parseCookies(req)[COOKIE]; if (t) run('DELETE FROM sessions WHERE token_hash=?', sha(t)); };
export const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

export const publicUser = (u) => u && ({
  id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLES[u.role]?.label, status: u.status,
  prefs: J(u.prefs, {}), perms: [...effectivePerms(u)], isStaff: isStaff(u),
});

// ---- rate limit (in-memory sliding window) ---------------------------------
const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  const t = now();
  const arr = (buckets.get(key) || []).filter((x) => t - x < windowMs);
  if (arr.length >= max) { buckets.set(key, arr); return false; }
  arr.push(t); buckets.set(key, arr); return true;
}
setInterval(() => { const t = now(); for (const [k, a] of buckets) if (!a.some((x) => t - x < 3600000)) buckets.delete(k); }, 600000).unref();

// ---- audit log -------------------------------------------------------------
export function audit(req, user, action, target = '', detail = '') {
  run('INSERT INTO activity_log(user_id,user_name,action,target,detail,ip,ts) VALUES(?,?,?,?,?,?,?)',
    user?.id ?? null, user?.name ?? 'anonymous', action, String(target), typeof detail === 'string' ? detail : JSON.stringify(detail), req ? clientIp(req) : '', now());
}
