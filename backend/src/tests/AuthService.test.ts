import { AuthService } from '../services/AuthService';

describe('AuthService', () => {
  const mockBotToken = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
  const mockInitData = 'auth_date=1616616616&hash=d6e2467d5634628e4699564619442e1262d642d62d642d62d642d62d642d62d6&user={"id":123,"first_name":"Test","username":"testuser"}';

  beforeAll(() => {
    process.env.JWT_SECRET = 'test_secret';
  });

  // We can't easily mock crypto here without more setup, so let's do a basic test for parsing
  it('should parse initData correctly', () => {
    const userData = AuthService.parseInitData(mockInitData);
    expect(userData).toBeDefined();
    expect(userData.id).toBe(123);
    expect(userData.username).toBe('testuser');
  });

  it('should generate a token for a user', () => {
    const user = { id: '123', username: 'testuser' };
    const token = AuthService.generateToken(user);
    expect(token).toBeDefined();
    expect(typeof token).toBe('string');
  });

  it('should verify a valid token', () => {
    const user = { id: '123', username: 'testuser' };
    const token = AuthService.generateToken(user);
    const decoded = AuthService.verifyToken(token);
    expect(decoded).toBeDefined();
    expect(decoded.id).toBe('123');
    expect(decoded.username).toBe('testuser');
  });

  it('should return null for an invalid token', () => {
    const decoded = AuthService.verifyToken('invalid.token.here');
    expect(decoded).toBeNull();
  });
});
