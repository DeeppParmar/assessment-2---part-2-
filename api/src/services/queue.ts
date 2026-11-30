import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';

export const redisConnection = new IORedis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

export const notificationQueue = new Queue('notifications', {
  connection: redisConnection as never,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 500 },
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export const reconciliationQueue = new Queue('reconciliation', {
  connection: redisConnection as never,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'fixed', delay: 1000 },
    removeOnComplete: 50,
  },
});
