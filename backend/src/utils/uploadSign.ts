import crypto from 'crypto';

/**
 * Uploaded files are served from /uploads which cannot use Bearer auth
 * (attachments render via <img src> / <a href>). Instead the API returns
 * short-lived HMAC-signed URLs and app.ts verifies the signature.
 */

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6h — longer than a mini-app session

function secret(): string {
  return process.env.UPLOADS_SIGNING_SECRET || process.env.JWT_SECRET || '';
}

function hmac(filename: string, exp: number | string): string {
  return crypto.createHmac('sha256', secret()).update(`${filename}:${exp}`).digest('hex');
}

/** `/uploads/<file>` -> `/uploads/<file>?exp=...&sig=...` */
export function signUploadUrl(storedUrl: string, ttlMs = DEFAULT_TTL_MS): string {
  const filename = storedUrl.split('/').pop() || '';
  const exp = Date.now() + ttlMs;
  return `/uploads/${encodeURIComponent(filename)}?exp=${exp}&sig=${hmac(filename, exp)}`;
}

export function verifyUploadSignature(filename: string, exp?: string, sig?: string): boolean {
  if (!exp || !sig || !secret()) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Date.now()) return false;
  const expected = hmac(filename, exp);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(String(sig), 'hex'));
  } catch {
    return false;
  }
}
