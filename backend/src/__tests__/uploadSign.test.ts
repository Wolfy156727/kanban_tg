import { describe, it, expect, beforeAll } from 'vitest';
import { signUploadUrl, verifyUploadSignature } from '../utils/uploadSign';

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret';
});

function parseSigned(url: string) {
  const u = new URL('http://x' + url);
  return {
    filename: decodeURIComponent(u.pathname.split('/').pop()!),
    exp: u.searchParams.get('exp') ?? undefined,
    sig: u.searchParams.get('sig') ?? undefined,
  };
}

describe('upload URL signing', () => {
  it('signs and verifies a round trip', () => {
    const { filename, exp, sig } = parseSigned(signUploadUrl('/uploads/abc123.png'));
    expect(filename).toBe('abc123.png');
    expect(verifyUploadSignature(filename, exp, sig)).toBe(true);
  });

  it('rejects a tampered filename', () => {
    const { exp, sig } = parseSigned(signUploadUrl('/uploads/abc123.png'));
    expect(verifyUploadSignature('other.png', exp, sig)).toBe(false);
  });

  it('rejects an expired link', () => {
    const { filename, exp, sig } = parseSigned(signUploadUrl('/uploads/abc123.png', -1000));
    expect(verifyUploadSignature(filename, exp, sig)).toBe(false);
  });

  it('rejects missing params', () => {
    expect(verifyUploadSignature('abc123.png', undefined, undefined)).toBe(false);
  });
});
