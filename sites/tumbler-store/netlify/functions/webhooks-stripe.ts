// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/stripe-webhook.ts.
import type { Config, Context } from '@netlify/functions';
import { handleStripeWebhook } from '../../src/server/handlers/stripe-webhook';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, _context: Context) => {
  const deps = buildDeps();
  try {
    return await handleStripeWebhook(req, deps);
  } catch (e) {
    return serverError(deps.log, 'webhooks-stripe', e);
  }
};

export const config: Config = { path: '/api/webhooks/stripe' };
