import type { FastifyInstance } from 'fastify';
import { siteInputSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { recordUsage, writeAudit } from '../services/entitlements.js';
import { loadMeter, requireGenerations } from '../services/meter.js';
import { deleteSite, getSite, listSites, saveSite, siteSlug } from '../services/sites.js';

export async function registerSiteRoutes(app: FastifyInstance, db: Database): Promise<void> {
  /* ────────────────────────────── Saved sites ─────────────────────────────── */

  app.get('/sites', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const sites = await listSites(db, auth.activeOrgId);
    return { sites };
  });

  app.post('/sites', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const input = parseBody(siteInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter);

    const site = await saveSite(db, input, auth.userId, auth.activeOrgId);

    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'site',
      refId: site.id,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'sites.created',
      entityType: 'site',
      entityId: site.id,
      meta: { kind: site.kind, tone: site.tone },
    });

    reply.code(201);
    return { site };
  });

  app.get('/sites/:id', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const { id } = request.params as { id: string };
    const site = await getSite(db, auth.activeOrgId, id);
    if (!site) throw ApiError.notFound('That site could not be found.');
    return { site };
  });

  /* Downloads the generated single-file site. The document is fully escaped at
     render time, so it is served as an inert attachment rather than a live page. */
  app.get('/sites/:id/export', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const { id } = request.params as { id: string };
    const site = await getSite(db, auth.activeOrgId, id);
    if (!site) throw ApiError.notFound('That site could not be found.');

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'sites.exported',
      entityType: 'site',
      entityId: site.id,
    });

    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${siteSlug(site.name)}.html"`);
    reply.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    return reply.send(site.html);
  });

  app.delete('/sites/:id', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');
    const { id } = request.params as { id: string };

    const removed = await deleteSite(db, auth.activeOrgId, id);
    if (!removed) throw ApiError.notFound('That site could not be found.');

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'sites.deleted',
      entityType: 'site',
      entityId: id,
    });

    reply.code(204);
    return null;
  });
}
