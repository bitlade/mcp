#!/usr/bin/env node
/**
 * Bitlade Pay MCP server — minimal JSON-RPC 2.0 over stdio (newline-delimited), no dependencies.
 * Env: BITLADE_API_KEY (required for API tools), BITLADE_API_BASE (default https://api.bitlade.com).
 * Implements: initialize, ping, tools/list, tools/call, resources/list, resources/read.
 */
import { FRAMEWORKS, getGuide } from "./guides.js";

declare const process: any;

const BASE = ((process.env.BITLADE_API_BASE as string | undefined) ?? "https://api.bitlade.com").replace(/\/+$/, "");
const KEY = process.env.BITLADE_API_KEY as string | undefined;
const PROTOCOL = "2024-11-05";

async function api(method: string, path: string, body?: unknown, idem?: string): Promise<unknown> {
  if (!KEY) throw new Error("BITLADE_API_KEY is not set in the MCP server environment.");
  const headers: Record<string, string> = { Authorization: `Bearer ${KEY}`, Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (idem) headers["Idempotency-Key"] = idem;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) throw new Error(`Bitlade API ${res.status}: ${json?.error?.code ?? ""} ${json?.error?.message ?? text}`.trim());
  return json;
}

function query(a: any, keys: string[]): string {
  const q = new URLSearchParams();
  for (const k of keys) if (a?.[k] !== undefined && a?.[k] !== "") q.set(k, String(a[k]));
  const s = q.toString();
  return s ? `?${s}` : "";
}

const str = (description: string) => ({ type: "string", description });

const TOOLS = [
  {
    name: "create_invoice",
    description: "Create a crypto payment invoice. Returns checkout_url to send the customer to. Test-mode keys (tp_test_) create test invoices.",
    inputSchema: {
      type: "object", required: ["amount"],
      properties: {
        amount: str('Decimal string in `currency`, e.g. "49.90" (JPY has 0 decimals, KWD 3)'),
        currency: str('Default "USD". Any code from list_currencies: EUR, GBP, TRY, ... or BTC, ETH, USDT'),
        order_id: str("Your own order reference"),
        description: str("Shown on the checkout page"),
        assets: { type: "array", items: { type: "string" }, description: "Restrict coins (codes from GET /v1/assets), e.g. BTC, ETH, BNB, USDT_ETH, USDC_ETH, USDT_BSC, USDC_BSC, USDC_BASE, USDT_ARB, USDC_POL, POL, AVAX, SOL, USDC_SOL, USDT_SOL, LTC" },
        customer_email: str("Optional"),
        redirect_url: str("Where to send the customer after payment"),
        cancel_url: str("Where to send the customer if they cancel"),
        metadata: { type: "object", description: "Free-form key/values returned in webhooks" },
        idempotency_key: str("Makes retries safe"),
      },
    },
  },
  { name: "get_invoice", description: "Fetch an invoice by id (inv_...).", inputSchema: { type: "object", required: ["id"], properties: { id: str("Invoice id") } } },
  {
    name: "list_invoices", description: "List invoices, newest first.",
    inputSchema: { type: "object", properties: { limit: { type: "number" }, starting_after: str("Invoice id cursor"), status: str("pending|confirming|paid|underpaid|overpaid|expired|canceled") } },
  },
  { name: "cancel_invoice", description: "Cancel an unpaid invoice.", inputSchema: { type: "object", required: ["id"], properties: { id: str("Invoice id") } } },
  { name: "list_assets", description: "List supported coins/networks with minimum amounts.", inputSchema: { type: "object", properties: {} } },
  { name: "list_currencies", description: "List invoice currencies (fiat and crypto) and their decimals.", inputSchema: { type: "object", properties: {} } },
  {
    name: "simulate_payment", description: "TEST MODE ONLY (tp_test_ key): move a test invoice to a status and fire the real webhook.",
    inputSchema: { type: "object", required: ["id", "status"], properties: { id: str("Invoice id"), status: str("confirming|paid|underpaid|overpaid|expired") } },
  },
  {
    name: "list_refunds", description: "List refund cases (Bitlade refunds overpayments and late payments to the customer). Read-only.",
    inputSchema: { type: "object", properties: { invoice_id: str("Filter by invoice"), status: str("e.g. awaiting_address, queued, completed"), limit: { type: "number" } } },
  },
  { name: "get_refund", description: "Fetch one refund case (re_...).", inputSchema: { type: "object", required: ["id"], properties: { id: str("Refund id") } } },
  {
    name: "list_late_payments", description: "List payments that arrived after an invoice was paid, expired or canceled.",
    inputSchema: { type: "object", properties: { invoice_id: str("Filter by invoice"), limit: { type: "number" } } },
  },
  {
    name: "get_integration_guide",
    description: "Step-by-step instructions + code to integrate Bitlade Pay into a specific stack. Call this FIRST when asked to add crypto payments to a site.",
    inputSchema: { type: "object", properties: { framework: str(`One of: ${FRAMEWORKS.join(", ")}`) } },
  },
];

async function callTool(name: string, a: any): Promise<string> {
  switch (name) {
    case "create_invoice": {
      const { idempotency_key, ...body } = a ?? {};
      return JSON.stringify(await api("POST", "/v1/invoices", { currency: "USD", ...body }, idempotency_key), null, 2);
    }
    case "get_invoice": return JSON.stringify(await api("GET", `/v1/invoices/${encodeURIComponent(String(a?.id ?? ""))}`), null, 2);
    case "list_invoices": {
      const q = new URLSearchParams();
      for (const k of ["limit", "starting_after", "status"]) if (a?.[k] !== undefined) q.set(k, String(a[k]));
      const qs = q.toString();
      return JSON.stringify(await api("GET", "/v1/invoices" + (qs ? `?${qs}` : "")), null, 2);
    }
    case "cancel_invoice": return JSON.stringify(await api("POST", `/v1/invoices/${encodeURIComponent(String(a?.id ?? ""))}/cancel`, {}), null, 2);
    case "list_assets": return JSON.stringify(await api("GET", "/v1/assets"), null, 2);
    case "list_currencies": return JSON.stringify(await api("GET", "/v1/currencies"), null, 2);
    case "simulate_payment":
      return JSON.stringify(await api("POST", `/v1/invoices/${encodeURIComponent(String(a?.id ?? ""))}/simulate`, { status: String(a?.status ?? "") }), null, 2);
    case "list_refunds": return JSON.stringify(await api("GET", "/v1/refunds" + query(a, ["invoice_id", "status", "limit"])), null, 2);
    case "get_refund": return JSON.stringify(await api("GET", `/v1/refunds/${encodeURIComponent(String(a?.id ?? ""))}`), null, 2);
    case "list_late_payments": return JSON.stringify(await api("GET", "/v1/late-payments" + query(a, ["invoice_id", "limit"])), null, 2);
    case "get_integration_guide": return getGuide(String(a?.framework ?? "other"));
    default: throw Object.assign(new Error(`Unknown tool: ${name}`), { rpc: -32602 });
  }
}

const RESOURCES = FRAMEWORKS.map((f) => ({ uri: `bitlade://guide/${f}`, name: `Integration guide: ${f}`, mimeType: "text/markdown" }));

async function handle(msg: any): Promise<any | undefined> {
  const { id, method, params } = msg;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (id === undefined || id === null) return undefined; // notification (e.g. notifications/initialized)
  try {
    switch (method) {
      case "initialize":
        return ok({
          protocolVersion: PROTOCOL,
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: "bitlade-pay", version: "0.1.0" },
          instructions: "Bitlade Pay: call get_integration_guide to integrate crypto payments into a site; use create_invoice etc. to manage invoices.",
        });
      case "ping": return ok({});
      case "tools/list": return ok({ tools: TOOLS });
      case "tools/call": {
        try {
          const text = await callTool(params?.name, params?.arguments);
          return ok({ content: [{ type: "text", text }] });
        } catch (e: any) {
          if (e?.rpc) return fail(e.rpc, e.message);
          return ok({ content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
        }
      }
      case "resources/list": return ok({ resources: RESOURCES });
      case "resources/read": {
        const uri = String(params?.uri ?? "");
        const m = /^bitlade:\/\/guide\/(.+)$/.exec(uri);
        if (!m) return fail(-32602, `Unknown resource: ${uri}`);
        return ok({ contents: [{ uri, mimeType: "text/markdown", text: getGuide(m[1]) }] });
      }
      default: return fail(-32601, `Method not found: ${method}`);
    }
  } catch (e: any) {
    return fail(-32603, String(e?.message ?? e));
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  let nl: number;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg: any;
    try { msg = JSON.parse(line); } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
      continue;
    }
    handle(msg).then((r) => { if (r) process.stdout.write(JSON.stringify(r) + "\n"); });
  }
});
