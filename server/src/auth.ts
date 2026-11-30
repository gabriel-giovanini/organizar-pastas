import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Request, Response, NextFunction } from 'express';
import { paths } from './config.js';
import { db, audit } from './db.js';

const secret = (() => {
  if (!fs.existsSync(paths.secret)) fs.writeFileSync(paths.secret, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(paths.secret, 'utf8');
})();

const hashPassword = (pw: string, salt: string) => crypto.scryptSync(pw, salt, 64).toString('hex');

export function createUser(email: string, name: string, password: string, role = 'user') {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT OR REPLACE INTO users(email, name, role, salt, password_hash) VALUES(?, ?, ?, ?, ?)')
    .run(email.toLowerCase(), name, role, salt, hashPassword(password, salt));
}

/** Inicializa usuário padrão único do sistema. */
export function seedUsers() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  if (c.c === 0) {
    createUser('usuario@smartdocs.local', 'Usuário', 'smartdocs', 'user');
  }
}

export type AuthUser = { id: number; email: string; name: string; role: string };

function sign(payload: object) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function verify(token: string): AuthUser | null {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (p.exp < Date.now()) return null;
  return p.user;
}

export function login(email: string, password: string) {
  const u = db.prepare('SELECT * FROM users LIMIT 1').get() as any;
  const user: AuthUser = u
    ? { id: u.id, email: u.email, name: u.name, role: u.role || 'user' }
    : { id: 1, email: 'usuario@smartdocs.local', name: 'Usuário', role: 'user' };
  return { token: sign({ user, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 }), user };
}

declare global {
  namespace Express { interface Request { user?: AuthUser } }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : typeof req.query.t === 'string' ? req.query.t : null;
  const user = token ? verify(token) : null;
  // Acesso direto e unificado: sempre autentica com o usuário da sessão ou usuário padrão
  req.user = user || { id: 1, email: 'usuario@smartdocs.local', name: 'Usuário', role: 'user' };
  next();
}

// Sem restrição de papéis: tudo unificado em um único nível de acesso
export const requireRole = (..._roles: string[]) => (_req: Request, _res: Response, next: NextFunction) => {
  next();
};
