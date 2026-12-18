import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { requireAuth } from './auth.js';
import { config, hasWebBuild, ownerSetupState } from './config.js';
import type { Database } from './db.js';
import { ApiError, guardUnsafeRequest, securityHeaders } from './http.js';
import { ProcessingQueue } from './queue.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerClipRoutes } from './routes/clips.js';
import { registerProjectRoutes } from './routes/projects.js';

export interface CreateAppOptions {
  db: Database;
  logger?: boolean;
  queue?: ProcessingQueue;
}

const FALLBACK_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FAZZY CLIPS AI</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0612;color:#f3ecff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center;padding:24px}
.card{max-width:520px;border:1px solid rgba(168,120,255,.35);background:rgba(26,16,46,.8);border-radius:24px;padding:36px 28px}
h1{margin:0 0 8px;font-size:26px;letter-spacing:.02em}p{margin:8px 0;color:#b9a8d9;line-height:1.5}
code{background:#1c1233;border-radius:8px;padding:3px 7px;color:#d9c7ff}</style></head>
<body><div class="card"><h1>FAZZY CLIPS AI</h1>
<p>One video in. Multiple viral clips out.</p>
<p>The web interface has not been built yet. Run <code>npm run build</code> to compile the frontend, then reload this page.</p>
</div></body></html>`;

function isApiPath(url: string): boolean {
  const path = url.split('?')[0] ?? '/';
  return path === '/api' || path.startsWith('/api/');
}

export async function createApp(options: CreateAppOptions): Promise<FastifyInstance> {
  const { db } = options;
  const queue = options.queue ?? new ProcessingQueue(db, (message, error) => {
    app.log.error({ err: error }, message);
  });

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(fastifyCookie);

  if (hasWebBuild()) {
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/',
      index: ['index.html'],
      wildcard: true,
      cacheControl: false,
      redirect: false,
    });
  }

  app.addHook('onRequest', async (request) => {
    if (isApiPath(request.url)) guardUnsafeRequest(request);
  });

  app.addHook('onSend', async (request, reply, payload) => {
    securityHeaders(reply);
    const path = request.url.split('?')[0] ?? '/';
    if (isApiPath(request.url)) {
      reply.header('cache-control', 'private, no-store');
    } else if (!reply.hasHeader('cache-control')) {
      if (path.startsWith('/assets/')) {
        reply.header('cache-control', 'public, max-age=31536000, immutable');
      } else if (path === '/' || path === '/index.html' || path === '/sw.js' || path === '/manifest.webmanifest') {
        reply.header('cache-control', 'no-cache');
      } else {
        reply.header('cache-control', 'public, max-age=86400');
      }
    }
    return payload;
  });

  // Error handler must be set BEFORE encapsulated plugins are registered: child
  // contexts inherit the handler from their parent realm at registration time.
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    const status = Number((error as { statusCode?: number }).statusCode) || 500;
    if (status >= 400 && status < 500) {
      let code = 'bad_request';
      let message = 'The request could not be processed. Check the data you sent and try again.';
      if (status === 413) {
        code = 'payload_too_large';
        message = 'The request is too large.';
      } else if (status === 415) {
        code = 'unsupported_media_type';
        message = 'The request content type is not supported.';
      } else if (status === 404) {
        code = 'not_found';
        message = 'Route not found.';
      }
      return reply.code(status).send({ error: { code, message } });
    }
    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send({
      error: { code: 'internal_error', message: 'Something went wrong on the server. Please try again.' },
    });
  });

  await app.register(
    async (api) => {
      await api.register(fastifyMultipart, {
        limits: {
          fileSize: config.maxUploadMb * 1024 * 1024,
          files: 1,
          fields: 10,
          parts: 12,
        },
        throwFileSizeLimit: true,
      });

      registerAuthRoutes(api, db);

      await api.register(async (secured) => {
        secured.addHook('preHandler', requireAuth(db));
        registerProjectRoutes(secured, db, queue);
        registerClipRoutes(secured, db);
      });
    },
    { prefix: '/api' },
  );

  app.setNotFoundHandler(async (request, reply) => {
    if (isApiPath(request.url)) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Route not found.' } });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Route not found.' } });
    }
    if (!hasWebBuild()) {
      reply.type('text/html; charset=utf-8');
      return reply.code(503).send(FALLBACK_HTML);
    }
    const path = request.url.split('?')[0] ?? '/';
    if (extname(path)) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'File not found.' } });
    }
    const indexPath = `${config.webDist}/index.html`;
    if (!existsSync(indexPath)) {
      return reply.code(503).type('text/html; charset=utf-8').send(FALLBACK_HTML);
    }
    reply.header('cache-control', 'no-cache');
    return reply.type('text/html; charset=utf-8').send(readFileSync(indexPath));
  });

  await app.ready();
  app.log.info(
    ownerSetupState().configured
      ? 'Owner-only access is enabled.'
      : 'Owner password is not configured yet; login is disabled until FAZZY_CLIPS_OWNER_PASSWORD is set.',
  );
  return app;
}
