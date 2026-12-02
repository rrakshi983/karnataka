import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: number;
  name: string;
  username: string | null;
  email: string;
  phone: string;
  age: number | null;
  gender: string | null;
  blood_group: string | null;
  allergies: string | null;
  emergency_contact: string | null;
  address: string | null;
  district: string;
  role: 'patient' | 'admin';
  created_at: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
  authSource?: 'bearer' | 'cookie';
}

export const SESSION_COOKIE_NAME = 'kc_session';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one digit.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g., @, #, $, !).';
  }
  return null;
}

export function createSessionToken(userId: number, role: 'patient' | 'admin'): string {
  const rawId = crypto.randomBytes(24).toString('hex');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`${userId}:${role}:${rawId}`).digest('hex');
  const token = `${rawId}.${sig}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (token, user_id, role, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(token, userId, role, expiresAt);

  return token;
}

export function revokeSessionToken(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(process.env.APP_URL?.startsWith('https://'));

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(process.env.APP_URL?.startsWith('https://'));

  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSafeCookieMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const requestedWith = String(req.headers['x-requested-with'] || '');
  if (requestedWith === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let source: 'bearer' | 'cookie' = 'bearer';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    source = 'bearer';
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      source = 'cookie';
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (source === 'cookie' && !isSafeCookieMutation(req)) {
    res.status(403).json({ error: 'CSRF check failed for session cookie mutation.' });
    return;
  }

  const session = db.prepare(`
    SELECT s.token, s.user_id, s.expires_at,
           u.id, u.name, u.username, u.email, u.phone, u.age, u.gender, u.blood_group,
           u.allergies, u.emergency_contact, u.address, u.district, u.role, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token) as (AuthUser & { expires_at: string; token: string }) | undefined;

  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  req.user = {
    id: session.id,
    name: session.name,
    username: session.username,
    email: session.email,
    phone: session.phone,
    age: session.age,
    gender: session.gender,
    blood_group: session.blood_group,
    allergies: session.allergies,
    emergency_contact: session.emergency_contact,
    address: session.address,
    district: session.district || 'Hassan',
    role: session.role,
    created_at: session.created_at,
  };
  req.authToken = token;
  req.authSource = source;
  next();
}

export function requireRole(role: 'patient' | 'admin') {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role !== role) {
      res.status(403).json({ error: `Access denied. ${role === 'admin' ? 'Administrator' : 'Patient'} privileges required.` });
      return;
    }
    next();
  };
}
