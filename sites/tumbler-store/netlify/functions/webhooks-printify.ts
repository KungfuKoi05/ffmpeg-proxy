// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/printify-webhook.ts.
import type { Config, Context } from '@netlify/functions';
import { handlePrintifyWebhook } from '../../src/server/handlers/printify-webhook';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, _context: Context) => {
  const deps = buildDeps();
  try {
    return await handlePrintifyWebhook(req, deps);
  } catch (e) {
    return serverError(deps.log, 'webhooks-printify', e);
  }
};

export const config: Config = { path: '/api/webhooks/printify' };
