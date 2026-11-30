import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import promClient from 'prom-client';
import { config } from './config';
import { logger } from './logger';
import { pool } from './db/pool';
import { redisConnection } from './services/queue';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import { authRouter } from './routes/auth';
import { walletsRouter } from './routes/wallets';
import { beneficiariesRouter } from './routes/beneficiaries';
import { transfersRouter } from './routes/transfers';
import { paymentsRouter } from './routes/payments';
import { disputesRouter } from './routes/disputes';
import { statementsRouter } from './routes/statements';
import { opsRouter } from './routes/ops';

promClient.collectDefaultMetrics();

export const app = express();

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(requestIdMiddleware);
app.use(
  pinoHttp({
    logger,
    genReqId: (req) => (req as express.Request).requestId,
    customProps: (req) => ({ requestId: (req as express.Request).requestId }),
  })
);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'fincore-api' });
});

app.get('/ready', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    if (redisConnection.status === 'wait') {
      await redisConnection.connect().catch(() => {});
    }
    res.json({ status: 'ready', db: 'up' });
  } catch {
    res.status(503).json({ status: 'not_ready' });
  }
});

app.get('/metrics', async (_req, res) => {
  res.setHeader('Content-Type', promClient.register.contentType);
  res.send(await promClient.register.metrics());
});

app.get('/openapi.yaml', (_req, res) => {
  const docsPath = fs.existsSync('/app/docs/openapi.yaml')
    ? '/app/docs/openapi.yaml'
    : path.resolve(__dirname, '../../docs/openapi.yaml');
  if (fs.existsSync(docsPath)) {
    res.type('text/yaml').sendFile(docsPath);
  } else {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'openapi.yaml not generated yet', requestId: 'docs' } });
  }
});

app.get('/docs', (_req, res) => {
  res.type('text/html').send(`<!DOCTYPE html>
<html><head><title>FinCore API Docs</title>
<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" /></head>
<body><div id="swagger-ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({ url: '/openapi.yaml', dom_id: '#swagger-ui' });</script>
</body></html>`);
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1', walletsRouter);
app.use('/api/v1/beneficiaries', beneficiariesRouter);
app.use('/api/v1/transfers', transfersRouter);
app.use('/api/v1/payments', paymentsRouter);
app.use('/api/v1/disputes', disputesRouter);
app.use('/api/v1/statements', statementsRouter);
app.use('/api/v1/ops', opsRouter);

app.use((req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: req.requestId } });
});

app.use(errorHandler);
