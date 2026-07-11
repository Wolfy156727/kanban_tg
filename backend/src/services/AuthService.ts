import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const INIT_DATA_MAX_AGE_SEC = 24 * 60 * 60; // reject initData older than 24h (replay)

export class AuthService {
  static validateInitData(initData: string, botToken: string): boolean {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return false;
    params.delete('hash');

    const authDate = Number(params.get('auth_date'));
    if (!Number.isFinite(authDate) || Date.now() / 1000 - authDate > INIT_DATA_MAX_AGE_SEC) {
      return false;
    }

    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');

    const secretKey = crypto
      .createHmac('sha256', 'WebAppData')
      .update(botToken)
      .digest();

    const calculatedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    try {
      return crypto.timingSafeEqual(Buffer.from(calculatedHash, 'hex'), Buffer.from(hash, 'hex'));
    } catch {
      return false;
    }
  }

  static parseInitData(initData: string): any {
    const params = new URLSearchParams(initData);
    const userString = params.get('user');
    if (userString) {
      return JSON.parse(userString);
    }
    return null;
  }

  static generateToken(user: any, expiresIn: string = '24h'): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is not set in environment variables');
    }
    return jwt.sign(
      { id: user.id, username: user.username },
      secret,
      { expiresIn } as jwt.SignOptions
    );
  }

  static verifyToken(token: string): any {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is not set in environment variables');
    }
    try {
      return jwt.verify(token, secret);
    } catch (e) {
      return null;
    }
  }
}
