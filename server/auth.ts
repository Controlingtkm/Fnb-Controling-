import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { UserRole } from '../src/types/inventory';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : EPHEMERAL_SECRET;
}

export interface TokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: {
    id: number;
    email: string;
    full_name: string;
    role: UserRole;
    job_title?: string | null;
    is_demo: number;
  };
}

export function signAuthToken(uid: number, role: UserRole, ttlHours = 12): string {
  const payload: TokenPayload = {
    uid,
    role,
    exp: Date.now() + ttlHours * 3600 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.uid || !payload.role || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function createAuthMiddleware(db: DatabaseSync) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi tidak valid atau belum masuk. Silakan login terlebih dahulu.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAuthToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Token sesi kedaluwarsa atau tidak sah.' });
      return;
    }

    const user = db
      .prepare('SELECT id, email, full_name, role, job_title, is_active, is_demo FROM users WHERE id = ?')
      .get(payload.uid) as
      | { id: number; email: string; full_name: string; role: UserRole; job_title: string | null; is_active: number; is_demo: number }
      | undefined;

    if (!user || user.is_active !== 1) {
      res.status(403).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
      return;
    }

    req.authUser = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      job_title: user.job_title,
      is_demo: user.is_demo,
    };
    next();
  };
}

export function requireRoles(...allowed: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Belum terautentikasi.' });
      return;
    }
    if (!allowed.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Akses ditolak: role '${req.authUser.role}' tidak memiliki izin untuk tindakan ini.`,
      });
      return;
    }
    next();
  };
}
