// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/track.ts.
import type { Config, Context } from '@netlify/functions';
import { handleTrack } from '../../src/server/handlers/track';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, context: Context) => {
  const deps = buildDeps();
  try {
    return await handleTrack(req, deps, { ip: context.ip });
  } catch (e) {
    return serverError(deps.log, 'track-order', e);
  }
};

export const config: Config = { path: '/api/track' };
