import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { appError } from './imports.mjs';

const sessionCookie = 'trace_session';
const durationMs = 12 * 60 * 60 * 1000;
const roles = new Set(['administrator', 'investigator', 'viewer']);
const dummyHash = `scrypt:${'00'.repeat(16)}:${'00'.repeat(64)}`;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('Use a password with between 12 and 256 characters.');
  const salt = randomBytes(16);
  return `scrypt:${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, digest) {
  const safeHash = /^scrypt:[\da-f]{32}:[\da-f]{128}$/.test(digest || '') ? digest : dummyHash;
  const [, salt, expected] = safeHash.split(':');
  const validPassword = typeof password === 'string' && password.length <= 256;
  const actual = scryptSync(validPassword ? password : '', Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex')) && validPassword && digest === safeHash;
}

export function loadAccounts(config = '') {
  if (!config) return [];
  const list = JSON.parse(config);
  if (!Array.isArray(list) || list.length > 100) throw new Error('TRACE_ACCOUNTS must be an array of up to 100 accounts.');
  const names = new Set();
  return list.map(account => {
    if (!/^[a-zA-Z0-9._@-]{1,80}$/.test(account.username) || !roles.has(account.role) ||
        !/^scrypt:[\da-f]{32}:[\da-f]{128}$/.test(account.passwordHash) || names.has(account.username)) {
      throw new Error('Invalid or duplicate TRACE_ACCOUNTS entry.');
    }
    names.add(account.username);
    return { username: account.username, role: account.role, passwordHash: account.passwordHash };
  });
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function readSession(db, request) {
  const token = (request.headers.cookie ?? '').split(';').map(value => value.trim()).find(value => value.startsWith(`${sessionCookie}=`))?.slice(sessionCookie.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = digest(token);
  const row = db.prepare(`SELECT s.workspace, s.username, s.role, w.synthetic FROM sessions s
    JOIN workspaces w ON w.id = s.workspace WHERE s.token_hash = ? AND s.expires_at > ?`).get(tokenHash, Date.now());
  return row ? { ...row, demo: Boolean(row.synthetic), sandbox: Boolean(row.synthetic) && row.workspace.startsWith('sandbox-'), tokenHash } : null;
}

export function setSession(db, response, user, secureCookie, lifetimeMs = durationMs) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(digest(token), user.workspace, user.username, user.role, Date.now() + lifetimeMs);
  response.setHeader('Set-Cookie', `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${lifetimeMs / 1000}${secureCookie ? '; Secure' : ''}`);
  return user;
}

export function clearSession(db, response, session, secureCookie) {
  if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
  response.setHeader('Set-Cookie', `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie ? '; Secure' : ''}`);
}

export function requireRole(user, ...allowed) {
  if (!allowed.includes(user.role)) throw appError(403, 'This action is not available for your role.');
}

export function verifyOrigin(request, trustedOrigin) {
  const { origin, host } = request.headers;
  if (request.headers['sec-fetch-site'] === 'cross-site') throw appError(403, 'Cross-site requests are blocked.');
  if (!origin) return;
  if (origin === trustedOrigin) return;
  if (!trustedOrigin && (origin === `http://${host}` || origin === `https://${host}`)) return;
  throw appError(403, 'This request origin is not allowed.');
}
