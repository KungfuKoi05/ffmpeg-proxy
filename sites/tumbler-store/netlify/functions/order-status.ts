// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/order-status.ts.
import type { Config, Context } from '@netlify/functions';
import { handleOrderStatus } from '../../src/server/handlers/order-status';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, _context: Context) => {
  const deps = buildDeps();
  try {
    return await handleOrderStatus(req, deps);
  } catch (e) {
    return serverError(deps.log, 'order-status', e);
  }
};

export const config: Config = { path: '/api/order-status' };
