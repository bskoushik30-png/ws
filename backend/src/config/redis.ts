import { Redis } from 'ioredis';
import { env } from './env.js';

let redisClient: Redis | null = null;

export function getRedisConnection(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      if (env.NODE_ENV !== 'test') {
        console.warn('[Redis] Connection warning:', err.message);
      }
    });
  }
  return redisClient;
}

export async function checkRedisHealth(): Promise<'connected' | 'disconnected'> {
  try {
    const client = getRedisConnection();
    const pong = await Promise.race([
      client.ping(),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500)),
    ]);
    return pong === 'PONG' ? 'connected' : 'disconnected';
  } catch {
    return 'disconnected';
  }
}
