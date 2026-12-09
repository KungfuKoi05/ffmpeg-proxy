// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/checkout.ts.
import type { Config, Context } from '@netlify/functions';
import { handleCheckout } from '../../src/server/handlers/checkout';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, context: Context) => {
  const deps = buildDeps();
  try {
    return await handleCheckout(req, deps, { ip: context.ip });
  } catch (e) {
    return serverError(deps.log, 'checkout', e);
  }
};

export const config: Config = { path: '/api/checkout' };
