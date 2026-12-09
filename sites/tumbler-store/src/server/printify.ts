// Printify REST client (server only).
//
// Endpoint source: developers.printify.com was not reachable from the build
// environment, so paths and bodies were checked against the community SDK
// printify-sdk-js@1.5.0, which mirrors the official reference. Re-check each
// against developers.printify.com before going live (README checklist).
//   POST /v1/shops/{shop_id}/orders.json            create order — "creates a draft, you will send to production separately"
//   GET  /v1/shops/{shop_id}/orders/{order_id}.json order details (status, shipments)
//   POST /v1/shops/{shop_id}/orders/shipping.json   shipping cost (standard/express/priority/printify_express/economy, cents)
//
// DELIBERATELY MISSING: send_to_production. This code never sends an order to
// production. The owner approves each proof in the Printify dashboard (plan §7.4 step 5).

export const PRINTIFY_BASE_URL = 'https://api.printify.com';

export interface PrintifyAddress {
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  country: string;
  region: string;
  address1: string;
  address2?: string;
  city: string;
  zip: string;
}

export interface PrintifyOnTheFlyLineItem {
  print_provider_id: number;
  blueprint_id: number;
  variant_id: number;
  print_areas: Record<string, { src: string; scale: number; x: number; y: number; angle: number }[]>;
  quantity: number;
}

export interface PrintifyCreateOrder {
  external_id: string;
  label: string;
  line_items: PrintifyOnTheFlyLineItem[];
  shipping_method: number; // 1 = standard
  send_shipping_notification: boolean;
  address_to: PrintifyAddress;
}

export interface PrintifyShipment {
  carrier?: string;
  number?: string;
  url?: string;
  delivered_at?: string | null;
}

export interface PrintifyOrder {
  id: string;
  status: string;
  shipments?: PrintifyShipment[];
  total_price?: number;
  total_shipping?: number;
  created_at?: string;
  sent_to_production_at?: string;
  fulfilled_at?: string;
}

export class PrintifyApiError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`Printify API ${status}: ${body.slice(0, 300)}`);
  }
  /** 429 / 5xx / network problems are worth retrying; other 4xx are not. */
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface PrintifyClient {
  createOrder(body: PrintifyCreateOrder): Promise<{ id: string }>;
  getOrder(orderId: string): Promise<PrintifyOrder>;
  calculateShipping(body: { line_items: unknown[]; address_to: PrintifyAddress }): Promise<Record<string, number>>;
}

export function createPrintifyClient(opts: {
  token: string;
  shopId: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}): PrintifyClient {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl ?? PRINTIFY_BASE_URL;
  const shop = encodeURIComponent(opts.shopId);

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await f(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${opts.token}`,
          'Content-Type': 'application/json;charset=utf-8',
          'User-Agent': 'tumbler-store/0.1',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
      });
    } catch (e) {
      throw new PrintifyApiError(0, e instanceof Error ? e.message : String(e));
    }
    const text = await res.text();
    if (!res.ok) throw new PrintifyApiError(res.status, text);
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    createOrder: (body) => request('POST', `/v1/shops/${shop}/orders.json`, body),
    getOrder: (orderId) => request('GET', `/v1/shops/${shop}/orders/${encodeURIComponent(orderId)}.json`),
    calculateShipping: (body) => request('POST', `/v1/shops/${shop}/orders/shipping.json`, body),
  };
}
