import { EventEmitter } from 'events';
import { IncomingMessage, ServerResponse } from 'http';
import { Socket } from 'net';
import { describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  $disconnect: vi.fn(),
}));

vi.mock('../../src/infrastructure/database/prisma', () => ({
  prisma: mockPrisma,
}));

import app from '../../src/app';
import { env } from '../../src/config/env';

async function invokeApp(opts: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): Promise<{ status: number; headers: Record<string, unknown>; text: string; json: any }> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1', configurable: true });
    const req = new IncomingMessage(socket);
    req.method = opts.method.toUpperCase();
    req.url = opts.url;

    const rawBody = opts.body !== undefined ? JSON.stringify(opts.body) : '';
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(opts.headers ?? {})) {
      headers[k.toLowerCase()] = v;
    }
    if (rawBody) {
      headers['content-type'] = headers['content-type'] ?? 'application/json';
      headers['content-length'] = String(Buffer.byteLength(rawBody));
    }
    req.headers = headers;

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: any, ...args: any[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return origWrite(chunk, ...args);
    }) as any;

    res.end = ((chunk?: any, ...args: any[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const text = Buffer.concat(chunks).toString('utf8');
      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        text,
        json: parsed,
      });
      return origEnd(chunk, ...args);
    }) as any;

    (app as unknown as (req: IncomingMessage, res: ServerResponse, next: (err?: any) => void) => void)(
      req,
      res,
      (err?: any) => {
        if (err) reject(err);
      }
    );

    process.nextTick(() => {
      if (rawBody) req.push(rawBody);
      req.push(null);
      (req as EventEmitter).emit('end');
    });
  });
}

describe('API HTTP surface & security middleware', () => {
  it('GET /health returns ok with database connected status', async () => {
    const res = await invokeApp({ method: 'GET', url: '/health' });
    expect(res.status).toBe(200);
    expect(res.json.status).toBe('ok');
    expect(res.json.database).toBe('connected');
  });

  it('GET /openapi.json and GET /docs serve OpenAPI specification and Swagger UI', async () => {
    const specRes = await invokeApp({ method: 'GET', url: '/openapi.json' });
    expect(specRes.status).toBe(200);
    expect(specRes.json.openapi).toBe('3.0.3');
    expect(specRes.json.paths['/api/v1/splits/run-now']).toBeDefined();

    const docsRes = await invokeApp({ method: 'GET', url: '/docs' });
    expect(docsRes.status).toBe(200);
    expect(docsRes.text).toContain('swagger-ui');
  });

  it('validates request payloads and enforces auth + RBAC', async () => {
    const badReg = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/register',
      body: { email: 'not-an-email', password: 'weak' },
    });
    expect(badReg.status).toBe(422);

    const badOtp = await invokeApp({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      body: { email: 'ada@example.com', otp: '123' },
    });
    expect(badOtp.status).toBe(422);

    const unauth = await invokeApp({ method: 'GET', url: '/api/v1/wallets' });
    expect(unauth.status).toBe(401);

    const userToken = jwt.sign(
      { userId: 'u_1', email: 'user@example.com', role: 'USER' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '5m' }
    );
    const forbidden = await invokeApp({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(forbidden.status).toBe(403);
  });

  it('returns 404 JSON on unknown routes', async () => {
    const res = await invokeApp({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('NOT_FOUND');
  });
});
