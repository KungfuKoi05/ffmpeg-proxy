// Netlify Function (v2). Thin wrapper — the logic and its tests live in src/server/handlers/artwork.ts.
import type { Config, Context } from '@netlify/functions';
import { handleArtwork } from '../../src/server/handlers/artwork';
import { buildDeps } from '../../src/server/deps';
import { serverError } from '../../src/server/http';

export default async (req: Request, _context: Context) => {
  const deps = buildDeps();
  try {
    return await handleArtwork(req, deps);
  } catch (e) {
    return serverError(deps.log, 'artwork', e);
  }
};

export const config: Config = { path: '/api/artwork/*' };
