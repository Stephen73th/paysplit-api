import fs from 'fs';
import path from 'path';
import express, { Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { errorHandler } from './shared/errors/error.handler';
import { generalLimiter } from './shared/middleware/rate-limit.middleware';

// Routes
import authRoutes from './modules/auth/auth.routes';
import userRoutes from './modules/users/user.routes';
import kycRoutes from './modules/kyc/kyc.routes';
import walletRoutes from './modules/wallets/wallet.routes';
import beneficiaryRoutes from './modules/beneficiaries/beneficiary.routes';
import splitRuleRoutes from './modules/split-rules/split-rule.routes';
import splitRoutes from './modules/splits/split.routes';
import paymentRoutes from './modules/payments/payment.routes';
import ledgerRoutes from './modules/ledger/ledger.routes';
import adminRoutes from './modules/admin/admin.routes';

const app = express();

// Ensure BigInt values (e.g. minor currency units) serialize cleanly to strings in JSON responses
app.set('json replacer', (_key: string, value: unknown) =>
  typeof value === 'bigint' ? value.toString() : value
);

// Security & parsing
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", 'https://unpkg.com', "'unsafe-inline'"],
        'style-src': ["'self'", 'https://unpkg.com', "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'https://unpkg.com'],
      },
    },
  })
);
app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((s) => s.trim()),
    credentials: true,
  })
);
app.use(
  express.json({
    limit: '50kb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true }));
if (env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}
app.use(generalLimiter);

// Health check
app.get('/health', async (_req, res) => {
  let dbStatus: 'connected' | 'disconnected' = 'disconnected';
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }

  res.json({
    status: 'ok',
    service: 'paysplit-api',
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

// OpenAPI specification & Swagger UI
const openApiPath = path.resolve(process.cwd(), 'docs/openapi.json');

app.get('/openapi.json', (_req, res) => {
  if (!fs.existsSync(openApiPath)) {
    return res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'OpenAPI specification not found' },
    });
  }
  const spec = JSON.parse(fs.readFileSync(openApiPath, 'utf8'));
  return res.json(spec);
});

app.get('/docs', (_req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PaySplit API Docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.onload = () => {
        SwaggerUIBundle({
          url: '/openapi.json',
          dom_id: '#swagger-ui',
        });
      };
    </script>
  </body>
</html>`);
});

// API routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/kyc', kycRoutes);
app.use('/api/v1/wallets', walletRoutes);
app.use('/api/v1/beneficiaries', beneficiaryRoutes);
app.use('/api/v1/split-rules', splitRuleRoutes);
app.use('/api/v1/splits', splitRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/ledger', ledgerRoutes);
app.use('/api/v1/admin', adminRoutes);

// 404
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' },
  });
});

// Global error handler (must be last)
app.use(errorHandler);

export default app;
