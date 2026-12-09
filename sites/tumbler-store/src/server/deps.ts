// Wires real services from env. Handlers take these as arguments so tests can pass fakes.
import Stripe from 'stripe';
import { readEnv, type Env } from './env';
import { createBlobsKV, createMemoryKV, type KV } from './kv';
import { createPrintifyClient, type PrintifyClient } from './printify';
import { createEmailSender, type EmailSender } from './email';
import { consoleLogger, type Logger } from './http';

/** The subset of the Stripe SDK the handlers use. */
export interface StripeLike {
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams): Promise<{ id: string; url: string | null }>;
      retrieve(id: string): Promise<Stripe.Checkout.Session>;
    };
  };
  webhooks: {
    constructEventAsync(payload: string, header: string, secret: string): Promise<Stripe.Event>;
  };
}

export interface Deps {
  env: Env;
  kv: KV;
  stripe: StripeLike | null;
  printify: PrintifyClient | null;
  email: EmailSender;
  log: Logger;
  now: () => Date;
}

let memoryKv: KV | null = null;

export function buildDeps(source: Record<string, string | undefined> = process.env): Deps {
  const env = readEnv(source);
  const log = consoleLogger;
  const kv = env.ORDER_STORE === 'memory' ? (memoryKv ??= createMemoryKV()) : createBlobsKV('orders');
  return {
    env,
    kv,
    stripe: env.STRIPE_SECRET_KEY ? (new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 8000 }) as unknown as StripeLike) : null,
    printify:
      env.PRINTIFY_API_TOKEN && env.PRINTIFY_SHOP_ID
        ? createPrintifyClient({ token: env.PRINTIFY_API_TOKEN, shopId: env.PRINTIFY_SHOP_ID })
        : null,
    email: createEmailSender(env, log),
    log,
    now: () => new Date(),
  };
}
