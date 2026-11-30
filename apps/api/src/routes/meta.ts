import type { FastifyInstance } from 'fastify';
import type { MetaPayload } from '@moneva/shared';
import { PLANS } from '@moneva/shared';
import { config } from '../config.js';

const MODULES: MetaPayload['modules'] = [
  { key: 'accounts', name: 'Accounts & Profiles', phase: 'Phase 1', status: 'shipped' },
  { key: 'workspaces', name: 'Workspaces & Roles', phase: 'Phase 1', status: 'shipped' },
  { key: 'billing', name: 'Plans & Entitlements', phase: 'Phase 1', status: 'shipped' },
  { key: 'assistant', name: 'Central AI Assistant', phase: 'Phase 2', status: 'planned' },
  { key: 'business-builder', name: 'AI Business Builder', phase: 'Phase 3', status: 'planned' },
  { key: 'opportunities', name: 'Income Opportunity Finder', phase: 'Phase 3', status: 'planned' },
  { key: 'content-studio', name: 'AI Content Studio', phase: 'Phase 3', status: 'planned' },
  { key: 'site-builder', name: 'AI Website & App Builder', phase: 'Phase 4', status: 'planned' },
  { key: 'products', name: 'Digital Product Creator', phase: 'Phase 5', status: 'planned' },
  { key: 'marketplace', name: 'Marketplace', phase: 'Phase 5', status: 'planned' },
  { key: 'automations', name: 'AI Automation Assistant', phase: 'Phase 6', status: 'planned' },
  { key: 'analytics', name: 'Business Analytics', phase: 'Phase 6', status: 'planned' },
];

export async function registerMetaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/meta', async () => {
    const payload: MetaPayload = {
      name: config.appName,
      version: config.version,
      phase: config.phase,
      authMode: config.authMode,
      supabaseConfigured: config.supabaseConfigured,
      aiProviderConfigured: config.aiProviderConfigured,
      plans: PLANS,
      modules: MODULES,
    };
    return payload;
  });

  app.get('/plans', async () => ({ plans: PLANS }));
}
