// GET /ebook/buy -> creates a Stripe Checkout session and sends the buyer to it.
import { PRODUCT, stripe, page } from '../../ebook-lib/shared.js';

export async function onRequestGet({ request, env }) {
  if (!env.STRIPE_SECRET_KEY) return page('Coming soon', '<h1>Almost ready</h1><p>Checkout is being set up. Please try again soon.</p><p><a class="button" href="/">Back to JetMajlis</a></p>', 503);
  const origin = new URL(request.url).origin;
  const { ok, data } = await stripe(env, 'checkout/sessions', {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': PRODUCT.currency,
    'line_items[0][price_data][unit_amount]': String(PRODUCT.amount),
    'line_items[0][price_data][product_data][name]': PRODUCT.name,
    'line_items[0][price_data][product_data][description]': '25 things every passenger should know. English + Arabic PDF, 66 pages.',
    'metadata[product]': 'flight-secrets',
    'payment_intent_data[metadata][product]': 'flight-secrets',
    allow_promotion_codes: 'true',
    success_url: origin + '/ebook/thanks?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/#ebook',
  });
  if (!ok || !data.url) return page('Checkout error', '<h1>Something went wrong</h1><p>We couldn\'t open checkout. Please try again in a minute.</p><p><a class="button" href="/#ebook">Back</a></p>', 502);
  return new Response(null, { status: 303, headers: { Location: data.url, 'Cache-Control': 'no-store' } });
}
