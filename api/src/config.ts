import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('postgres://fincore:fincore_dev_pass@postgres:5432/fincore'),
  REDIS_URL: z.string().default('redis://redis:6379'),
  JWT_SECRET: z.string().min(16).default('dev_jwt_secret_change_in_prod_min_32_chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_change_in_prod_min_32_chars'),
  RISK_SERVICE_URL: z.string().default('http://risk:8000'),
  RISK_SERVICE_TOKEN: z.string().default('dev_risk_service_token_32_chars_min'),
  PAYMENT_PROVIDER: z.enum(['MOCK', 'STRIPE']).default('MOCK'),
  MOCK_WEBHOOK_SECRET: z.string().default('dev_mock_webhook_secret_32_chars'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  SMTP_HOST: z.string().default('mailpit'),
  SMTP_PORT: z.coerce.number().default(1025),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
});

export const config = envSchema.parse(process.env);
