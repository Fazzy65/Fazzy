import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { config, hasWebBuild } from './config.js';
import type { Database } from './db.js';
import { ApiError } from './lib/errors.js';
import { guardUnsafeRequest, securityHeaders } from './http.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAccountRoutes } from './routes/account.js';
import { registerOrgRoutes } from './routes/orgs.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerAssistantRoutes } from './routes/assistant.js';
import { registerGrowthRoutes } from './routes/growth.js';
import { registerSiteRoutes } from './routes/sites.js';
import { registerProductRoutes } from './routes/products.js';
import { registerAutomationRoutes } from './routes/automations.js';
import { registerBillingRoutes } from './routes/billing.js';
import { baseUrlFromRequest, injectSeo, robotsTxt, sitemapXml } from './seo.js';

export async function createApp(options: { db: Database; logger?: boolean }): Promise<FastifyInstance> {
  const { db } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: true,
    bodyLimit: 1_048_576,
    disableRequestLogging: !options.logger,
  });

  await app.register(cookie);

  app.addHook('onSend', async (_request, reply) => {
    securityHeaders(reply);
  });

  /**
   * The client is a single-page app; rewrite HTML documents with route-aware SEO
   * tags, structured data and crawlable marketing copy so search engines can
   * index the public pages without executing JavaScript.
   */
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.method !== 'GET') return payload;
    const contentType = String(reply.getHeader('content-type') ?? '');
    if (!contentType.includes('text/html')) return payload;
    const pathname = (request.url.split('?')[0] || '/').split('#')[0] || '/';
    if (pathname.startsWith('/api/')) return payload;
    const html =
      typeof payload === 'string' ? payload : Buffer.isBuffer(payload) ? payload.toString('utf8') : null;
    if (html === null) return payload;
    const rewritten = injectSeo(html, pathname, baseUrlFromRequest(request));
    reply.removeHeader('content-length');
    reply.removeHeader('etag');
    reply.header('cache-control', 'no-cache');
    return rewritten;
  });

  app.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/api/')) guardUnsafeRequest(request);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      reply.code(error.status);
      if (error.status === 429) {
        const retry = (error.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
        if (retry) reply.header('Retry-After', String(retry));
      }
      return reply.send({ error: { code: error.code, message: error.message, details: error.details } });
    }
    if (error instanceof ZodError) {
      reply.code(422);
      return reply.send({
        error: {
          code: 'unprocessable',
          message: 'Please check the highlighted fields and try again.',
          details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        },
      });
    }
    const fallback = error as { statusCode?: number; message?: string };
    const status =
      typeof fallback.statusCode === 'number' && fallback.statusCode >= 400 ? fallback.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'unhandled error');
    }
    reply.code(status);
    return reply.send({
      error: {
        code: status >= 500 ? 'internal_error' : 'request_error',
        message:
          status >= 500
            ? 'Something went wrong on our side. Please try again.'
            : fallback.message || 'That request could not be completed.',
      },
    });
  });

  app.get('/healthz', async () => ({
    status: 'ok',
    app: config.appName,
    version: config.version,
    phase: config.phase,
    storage: db.kind,
    authMode: config.authMode,
    uptimeSeconds: Math.round(process.uptime()),
  }));

  app.get('/robots.txt', async (request, reply) => {
    reply.type('text/plain; charset=utf-8');
    reply.header('cache-control', 'public, max-age=3600');
    return robotsTxt(baseUrlFromRequest(request));
  });

  app.get('/sitemap.xml', async (request, reply) => {
    reply.type('application/xml; charset=utf-8');
    reply.header('cache-control', 'public, max-age=3600');
    return sitemapXml(baseUrlFromRequest(request));
  });

  await app.register(
    async (api) => {
      await registerMetaRoutes(api);
      await registerAuthRoutes(api, db);
      await registerAccountRoutes(api, db);
      await registerOrgRoutes(api, db);
      await registerDashboardRoutes(api, db);
      await registerAssistantRoutes(api, db);
      await registerGrowthRoutes(api, db);
      await registerSiteRoutes(api, db);
      await registerProductRoutes(api, db);
      await registerAutomationRoutes(api, db);
      await registerBillingRoutes(api, db);
    },
    { prefix: '/api/v1' },
  );

  if (hasWebBuild() && existsSync(join(config.webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: config.webDist, wildcard: false, index: ['index.html'] });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        reply.code(404).send({ error: { code: 'not_found', message: 'Endpoint not found.' } });
        return;
      }
      reply.type('text/html').sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        reply.code(404).send({ error: { code: 'not_found', message: 'Endpoint not found.' } });
        return;
      }
      reply
        .code(200)
        .type('text/html')
        .send(
          `<!doctype html><html><head><meta charset="utf-8"><title>MONEVA AI</title></head>
           <body style="font-family:system-ui;padding:2rem">
             <h1>MONEVA AI — API is running</h1>
             <p>The web client has not been built yet. Run <code>npm run build</code>.</p>
             <p><a href="/api/v1/meta">/api/v1/meta</a> · <a href="/healthz">/healthz</a></p>
           </body></html>`,
        );
    });
  }

  return app;
}
