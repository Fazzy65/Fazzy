import type { FastifyInstance } from 'fastify';
import { productInputSchema, publishInputSchema } from '@moneva/shared';
import type { Database } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { parseBody, requireAuth, requireOrgAccess } from '../http.js';
import { recordUsage, writeAudit } from '../services/entitlements.js';
import { loadMeter, requireGenerations } from '../services/meter.js';
import {
  deleteProduct,
  getLedger,
  getListing,
  getProduct,
  listMarketplace,
  listProducts,
  productSlug,
  publishProduct,
  purchaseListing,
  renderProductMarkdown,
  saveProduct,
} from '../services/products.js';

export async function registerProductRoutes(app: FastifyInstance, db: Database): Promise<void> {
  /* ─────────────────────────── Digital product creator ────────────────────── */

  app.get('/products', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const products = await listProducts(db, auth.activeOrgId);
    return { products };
  });

  app.post('/products', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'ai.generate');

    const input = parseBody(productInputSchema, request.body);
    const meter = await loadMeter(db, auth.activeOrgId);
    requireGenerations(meter);

    const product = await saveProduct(db, input, auth.userId, auth.activeOrgId);
    await recordUsage(db, {
      orgId: auth.activeOrgId,
      userId: auth.userId,
      featureKey: 'ai_generations',
      refType: 'product',
      refId: product.id,
    });
    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'product.created',
      entityType: 'product',
      entityId: product.id,
      meta: { kind: input.kind, currency: product.currency },
    });

    reply.code(201);
    return { product: { ...product, listing: null } };
  });

  app.get('/products/:id', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');

    const { id } = request.params as { id: string };
    const product = await getProduct(db, auth.activeOrgId, id);
    if (!product) throw ApiError.notFound('That product could not be found in this workspace.');
    return { product };
  });

  app.get('/products/:id/export', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');

    const { id } = request.params as { id: string };
    const product = await getProduct(db, auth.activeOrgId, id);
    if (!product) throw ApiError.notFound('That product could not be found in this workspace.');

    reply.header('content-type', 'text/markdown; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="${productSlug(product.title)}.md"`);
    return renderProductMarkdown(product);
  });

  app.delete('/products/:id', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const { id } = request.params as { id: string };
    const removed = await deleteProduct(db, auth.activeOrgId, id);
    if (!removed) throw ApiError.notFound('That product could not be found in this workspace.');

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'product.deleted',
      entityType: 'product',
      entityId: id,
    });

    reply.code(204);
    return null;
  });

  app.post('/products/:id/publish', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const { id } = request.params as { id: string };
    const input = parseBody(publishInputSchema, request.body ?? {});
    const listing = await publishProduct(db, auth.activeOrgId, id, input);

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'product.published',
      entityType: 'marketplace_listing',
      entityId: listing.id,
      meta: { priceMinor: listing.priceMinor, status: listing.status },
    });

    reply.code(201);
    return { listing };
  });

  /* ─────────────────────────────── Marketplace ────────────────────────────── */

  app.get('/marketplace', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const listings = await listMarketplace(db, auth.activeOrgId);
    return { listings };
  });

  app.get('/marketplace/:id', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');

    const { id } = request.params as { id: string };
    const listing = await getListing(db, id);
    if (!listing) throw ApiError.notFound('That listing could not be found.');
    return { listing };
  });

  app.post('/marketplace/:id/purchase', async (request, reply) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.write');

    const { id } = request.params as { id: string };
    const result = await purchaseListing(db, auth.activeOrgId, id);

    await writeAudit(db, {
      orgId: auth.activeOrgId,
      actorId: auth.userId,
      action: 'marketplace.purchased',
      entityType: 'order',
      entityId: result.order.id,
      meta: {
        listingId: id,
        amountMinor: result.order.amountMinor,
        commissionMinor: result.order.commissionMinor,
      },
    });

    reply.code(201);
    return result;
  });

  /* ───────────────────────────────── Ledger ───────────────────────────────── */

  app.get('/ledger', async (request) => {
    const auth = await requireAuth(db, request);
    if (!auth.activeOrgId) throw ApiError.notFound('Create a workspace first.');
    await requireOrgAccess(db, auth, auth.activeOrgId, 'content.read');
    const ledger = await getLedger(db, auth.activeOrgId);
    return { ledger };
  });
}
