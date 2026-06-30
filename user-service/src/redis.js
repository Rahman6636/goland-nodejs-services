import { createClient } from 'redis';

// Redis stores temporary refresh-token sessions.
export const redis = createClient({
    url: process.env.REDIS_URL
});

// This helps see Redis connection problems in Docker logs.
redis.on('error', (error) => {
    console.error('Redis error:', error);
});

// Connect only once; repeated connect calls would throw an error.
export async function connectRedis() {
    if (!redis.isOpen) {
        await redis.connect();
    }
}
