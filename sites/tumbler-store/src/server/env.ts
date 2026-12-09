// Server-only configuration, read from environment variables (Netlify > Site
// configuration > Environment variables). Nothing in src/server/ is ever imported
// by browser code; `npm run check:secrets` scans the built site to prove it.

export interface Env {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  PRINTIFY_API_TOKEN?: string;
  PRINTIFY_SHOP_ID?: string;
  PRINTIFY_WEBHOOK_SECRET?: string;
  SITE_URL: string;
  CONTACT_EMAIL: string;
  EMAIL_PROVIDER: 'resend' | 'smtp' | 'log';
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  /** Hard stop on live payments until outside-employment approval is confirmed (plan §11 item 8). */
  LIVE_PAYMENTS_APPROVED: boolean;
  ORDER_STORE: 'blobs' | 'memory';
}

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const provider = clean(source.EMAIL_PROVIDER);
  return {
    STRIPE_SECRET_KEY: clean(source.STRIPE_SECRET_KEY),
    STRIPE_WEBHOOK_SECRET: clean(source.STRIPE_WEBHOOK_SECRET),
    PRINTIFY_API_TOKEN: clean(source.PRINTIFY_API_TOKEN),
    PRINTIFY_SHOP_ID: clean(source.PRINTIFY_SHOP_ID),
    PRINTIFY_WEBHOOK_SECRET: clean(source.PRINTIFY_WEBHOOK_SECRET),
    SITE_URL: (clean(source.SITE_URL) ?? clean(source.URL) ?? 'http://localhost:8888').replace(/\/$/, ''),
    CONTACT_EMAIL: clean(source.CONTACT_EMAIL) ?? 'DigitalDesignsbyKoi@gmail.com',
    EMAIL_PROVIDER: provider === 'resend' || provider === 'smtp' ? provider : 'log',
    EMAIL_FROM: clean(source.EMAIL_FROM),
    RESEND_API_KEY: clean(source.RESEND_API_KEY),
    SMTP_HOST: clean(source.SMTP_HOST),
    SMTP_PORT: clean(source.SMTP_PORT),
    SMTP_USER: clean(source.SMTP_USER),
    SMTP_PASS: clean(source.SMTP_PASS),
    LIVE_PAYMENTS_APPROVED: clean(source.LIVE_PAYMENTS_APPROVED) === 'true',
    ORDER_STORE: clean(source.ORDER_STORE) === 'memory' ? 'memory' : 'blobs',
  };
}

export const isLiveStripeKey = (key?: string) => !!key && (key.startsWith('sk_live_') || key.startsWith('rk_live_'));
