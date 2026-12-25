import { ConfigService } from '@nestjs/config';
import { buildRedisOptions } from './redis.config';

function configWith(url?: string): ConfigService {
  return { get: jest.fn().mockReturnValue(url) } as unknown as ConfigService;
}

describe('buildRedisOptions', () => {
  it('parses credentials, host, port and database from redis URLs', () => {
    expect(buildRedisOptions(configWith('redis://user:p%40ss@redis.internal:6380/3'))).toMatchObject({
      host: 'redis.internal',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 3,
    });
  });

  it('enables TLS for rediss URLs', () => {
    expect(buildRedisOptions(configWith('rediss://redis.internal'))).toMatchObject({
      host: 'redis.internal',
      port: 6379,
      db: 0,
      tls: {},
    });
  });

  it.each([
    undefined,
    '',
    'not-a-url',
    'http://redis.internal:6379',
    'redis://redis.internal/not-a-db',
  ])('rejects missing or unsafe REDIS_URL values: %p', (value) => {
    expect(() => buildRedisOptions(configWith(value))).toThrow();
  });
});
