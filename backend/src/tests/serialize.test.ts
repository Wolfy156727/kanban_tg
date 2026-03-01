import { serializeData } from '../utils/serialize';

describe('serializeData', () => {
  it('should convert BigInt to string', () => {
    const data = { id: BigInt(12345), name: 'Test' };
    const result = serializeData(data);
    expect(result.id).toBe('12345');
    expect(result.name).toBe('Test');
  });

  it('should handle nested objects and BigInts', () => {
    const data = {
      user: { id: BigInt(1), meta: { count: BigInt(100) } },
      items: [{ id: BigInt(2) }]
    };
    const result = serializeData(data);
    expect(result.user.id).toBe('1');
    expect(result.user.meta.count).toBe('100');
    expect(result.items[0].id).toBe('2');
  });

  it('should not affect normal numbers or strings', () => {
    const data = { count: 42, label: 'hello' };
    const result = serializeData(data);
    expect(result.count).toBe(42);
    expect(result.label).toBe('hello');
  });

  it('should handle null and undefined values', () => {
    const data = { foo: null, bar: undefined };
    const result = serializeData(data);
    expect(result.foo).toBe(null);
    expect(result.bar).toBe(undefined);
  });
});
