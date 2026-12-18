/** Framework-specific integration guides served by the get_integration_guide tool. */

const COMMON = `
RULES (all stacks)
1. The API key (tp_test_... / tp_live_...) and the webhook secret are SERVER-SIDE ONLY. Env vars: BITLADE_API_KEY, BITLADE_WEBHOOK_SECRET. Never put them in client code, NEXT_PUBLIC_*, VITE_*, git, or HTML.
2. Flow: server creates invoice (POST https://api.bitlade.com/v1/invoices, Bearer key) -> redirect customer to invoice.checkout_url -> Bitlade sends a signed webhook -> you fulfil the order on invoice.paid. The redirect_url page is NOT proof of payment; only the verified webhook (or GET /v1/invoices/{id}) is.
3. Webhook: read the RAW body, verify header Bitlade-Signature "t=<unix>,v1=<hex>" where v1 = HMAC_SHA256(secret, t + "." + rawBody), constant-time compare, reject if |now-t| > 300s. Respond 2xx fast. Dedupe on event.id. Order matching: use data.order_id.
4. Amounts are decimal STRINGS ("49.90"). Statuses: pending, confirming, paid, underpaid, overpaid, expired, canceled. Fulfil on paid and overpaid. "paid" needs the exact crypto amount unless the merchant turned on "Accept small underpayments" (console Settings, max 5%, optional USD cap); "underpaid" is not paid: do not fulfil.
5. Use Idempotency-Key header (e.g. your order id) on invoice creation. Develop with a tp_test_ key; drive test invoices with POST /v1/invoices/{id}/simulate {"status":"paid"}.
6. Currency: any code from GET /v1/currencies (USD, EUR, TRY, ... or BTC, ETH, USDT). Respect its decimals (JPY 0).
7. Other events: invoice.settled (money reached the merchant; info only), invoice.late_payment / refund.requested / refund.sent have data = {invoice, late_payment|refund}, NOT an Invoice: read data.invoice.order_id. Ignore unknown event types with 2xx.
8. Refunds of overpayments and late payments are handled by Bitlade (customer gets a claim link). Do not build your own refund flow. Network fees are deducted from the payment, never charged separately.
9. If invoice.verification_pending is true, the payment is confirmed but still being double-checked: show "verifying", do not ship yet; the paid webhook follows.
`;

const NODE = `
NODE / NEXT.JS / EXPRESS (TypeScript or JS)
npm i @bitlade/pay
\`\`\`ts
import { Bitlade, verifyWebhook } from "@bitlade/pay";
const bitlade = new Bitlade(process.env.BITLADE_API_KEY!);

// POST /api/checkout  (server only)
const invoice = await bitlade.createInvoice(
  { amount: order.total.toFixed(2), currency: "USD", order_id: order.id,
    redirect_url: \`\${SITE}/thanks?o=\${order.id}\`, cancel_url: \`\${SITE}/cart\` },
  \`order-\${order.id}\`);
return Response.redirect(invoice.checkout_url, 303);   // or res.redirect(303, ...)

// POST /api/bitlade-webhook  -- Next.js App Router
export async function POST(req: Request) {
  const raw = await req.text();                         // RAW body, do not req.json()
  let ev;
  try { ev = await verifyWebhook(raw, req.headers.get("bitlade-signature"), process.env.BITLADE_WEBHOOK_SECRET!); }
  catch { return new Response("bad signature", { status: 400 }); }
  if (await alreadyProcessed(ev.id)) return new Response("ok");
  if (ev.type === "invoice.paid" || ev.type === "invoice.overpaid") await markPaid(ev.data.order_id);
  await rememberEvent(ev.id);
  return new Response("ok");
}
\`\`\`
Express: use express.raw({ type: "application/json" }) on the webhook route ONLY, then verifyWebhook(req.body.toString("utf8"), req.get("bitlade-signature"), secret).
Without the SDK: fetch("https://api.bitlade.com/v1/invoices", { method:"POST", headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"}, body: JSON.stringify({...}) }).
`;

const PHP = `
PLAIN PHP / LARAVEL / SYMFONY
Copy Bitlade.php (single file, no composer needed) or: composer require bitlade/pay
\`\`\`php
require __DIR__.'/Bitlade.php';
$t = new \\Bitlade\\Client(getenv('BITLADE_API_KEY'));
$inv = $t->createInvoice(['amount'=>'49.90','currency'=>'USD','order_id'=>(string)$orderId,
  'redirect_url'=>$site.'/thanks','cancel_url'=>$site.'/cart'], 'order-'.$orderId);
header('Location: '.$inv['checkout_url'], true, 303); exit;

// webhook.php
$raw = file_get_contents('php://input');
try { $ev = \\Bitlade\\Client::verifyWebhook($raw, $_SERVER['HTTP_BITLADE_SIGNATURE'] ?? null, getenv('BITLADE_WEBHOOK_SECRET')); }
catch (Throwable $e) { http_response_code(400); exit; }
// dedupe on $ev['id'], then:
if (in_array($ev['type'], ['invoice.paid','invoice.overpaid'], true)) { markPaid($ev['data']['order_id']); }
http_response_code(200);
\`\`\`
Laravel: put the webhook route outside the web middleware group (or add it to VerifyCsrfToken $except) and read $request->getContent() for the raw body. Store the key in .env and config/services.php.
`;

const WORDPRESS = `
WORDPRESS / WOOCOMMERCE
Install the "Bitlade Pay for WooCommerce" plugin (integrations/woocommerce/bitlade-pay, zip the folder). WooCommerce > Settings > Payments > Bitlade Pay: paste API key(s), enable. In the Bitlade console set webhook URL to https://YOURSITE/wp-json/bitlade-pay/v1/webhook and paste the webhook secret in the plugin. Test mode checkbox switches to the tp_test_ key. No code needed.
For non-WooCommerce WordPress, use the PHP guide with wp_remote_post and a REST route (permission_callback __return_true, verify the signature yourself).
`;

const PYTHON = `
PYTHON (Django / Flask / FastAPI) -- raw HTTP, no SDK needed
\`\`\`python
import os, hmac, hashlib, time, json, requests
API = "https://api.bitlade.com"
def create_invoice(order_id, amount):
    r = requests.post(f"{API}/v1/invoices", timeout=30,
        headers={"Authorization": f"Bearer {os.environ['BITLADE_API_KEY']}", "Idempotency-Key": f"order-{order_id}"},
        json={"amount": f"{amount:.2f}", "currency": "USD", "order_id": str(order_id),
              "redirect_url": SITE + "/thanks", "cancel_url": SITE + "/cart"})
    r.raise_for_status()
    return r.json()["checkout_url"]          # redirect the customer here (HTTP 303)

def verify(raw: bytes, header: str, secret: str, tol=300):
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)  # note: repeated v1 keys keep the last
    t, sig = parts.get("t", ""), parts.get("v1", "")
    if not t.isdigit() or abs(time.time() - int(t)) > tol: raise ValueError("stale")
    exp = hmac.new(secret.encode(), t.encode() + b"." + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(exp, sig): raise ValueError("bad signature")
    return json.loads(raw)
\`\`\`
Django: use request.body (raw bytes) and @csrf_exempt on the webhook view. Flask: request.get_data(). FastAPI: await request.body().
`;

const OTHER = `
ANY OTHER STACK (Ruby, Go, Java, .NET, Shopify custom backend, static site + serverless)
Implement the 3 HTTP pieces from the rules above. Create invoice: POST https://api.bitlade.com/v1/invoices with JSON {amount, currency, order_id, redirect_url, cancel_url}; read checkout_url from the response. Webhook: HMAC-SHA256 over "<t>.<raw body>", hex, compare constant-time. Static sites: create a serverless function (Vercel/Netlify/Cloudflare) that holds the key; the browser only calls your function and then navigates to checkout_url. Full OpenAPI: https://docs.bitlade.com/openapi.yaml
`;

export const GUIDES: Record<string, string> = {
  nextjs: NODE, express: NODE, node: NODE,
  php: PHP, laravel: PHP, symfony: PHP,
  wordpress: WORDPRESS, woocommerce: WORDPRESS,
  python: PYTHON, django: PYTHON, flask: PYTHON, fastapi: PYTHON,
  other: OTHER,
};

export const FRAMEWORKS = Object.keys(GUIDES);

export function getGuide(framework: string): string {
  const key = framework.toLowerCase().replace(/[^a-z]/g, "");
  return COMMON + (GUIDES[key] ?? OTHER + `\n(Unknown framework "${framework}"; known: ${FRAMEWORKS.join(", ")})`);
}
