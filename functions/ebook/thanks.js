// GET /ebook/thanks?checkout_id=... -> after a Polar checkout. Verified buyers get a one-tap PDF download;
// otherwise it falls back to the Polar customer portal steps.
import { paidCheckout } from '../../ebook-lib/polar.js';
export async function onRequestGet({ request, env }) {
  const portal = 'https://polar.sh/jetmajlis/portal';
  const id = new URL(request.url).searchParams.get('checkout_id');
  const paid = env.EBOOK_KEY && await paidCheckout(env, id);
  if (paid) {
    const dl = '/ebook/download?checkout_id=' + encodeURIComponent(id);
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Thank you · JetMajlis</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(70% 60% at 50% 20%,#1d3466,#070d1e);color:#fff;font:16px/1.6 system-ui,sans-serif;padding:24px}main{max-width:560px;width:100%;text-align:center}h1{font-size:38px;margin:0 0 6px}p{color:#c4cfda}.ar{direction:rtl;font-family:"IBM Plex Sans Arabic","Geeza Pro",system-ui,sans-serif}a.b{display:block;background:#e3c27a;color:#101c2a;padding:20px 26px;font-weight:800;font-size:20px;text-decoration:none;border-radius:10px;margin:24px 0 10px;box-shadow:0 0 40px rgba(227,194,122,.35)}small{color:#8fa0b3}</style></head><body><main><h1>Thank you! ✈️</h1><p class="ar" style="font-size:20px;color:#e3c27a">شكراً لك! كتابك جاهز.</p><a class="b" href="${dl}">📘 Download Flight Secrets (PDF) · حمّل الكتاب</a><p><small>Bookmark this page: the download button works for 30 days. A receipt from Polar is in your email, and your copy is always in <a href="${portal}" style="color:#e3c27a">your Polar portal</a>.</small></p></main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Thank you · JetMajlis</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(70% 60% at 50% 20%,#1d3466,#070d1e);color:#fff;font:16px/1.6 system-ui,sans-serif;padding:24px}main{max-width:560px;width:100%;text-align:center}h1{font-size:36px;margin:0 0 6px}p{color:#c4cfda}.ar{direction:rtl;font-family:"IBM Plex Sans Arabic","Geeza Pro",system-ui,sans-serif}a.b{display:block;background:#e3c27a;color:#101c2a;padding:18px 26px;font-weight:800;font-size:18px;text-decoration:none;border-radius:8px;margin:22px 0 8px}ol{text-align:left;color:#dfe5f1;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:18px 18px 18px 38px;margin:18px 0}ol.ar{text-align:right;padding:18px 38px 18px 18px}li{margin:6px 0}small{color:#8fa0b3}hr{border:0;border-top:1px solid rgba(255,255,255,.1);margin:28px 0}</style></head><body><main>
<h1>Thank you! ✈️</h1><p>Your copy of <b>Flight Secrets</b> is ready.</p>
<a class="b" href="${portal}">📘 Download my ebook</a>
<ol><li>Tap <b>Download my ebook</b> above.</li><li>Enter the <b>email you used at checkout</b>. Polar sends you a short code.</li><li>Enter the code, then tap the <b>PDF file</b> under Flight Secrets to download it.</li></ol>
<p><small>You'll also get a receipt email from Polar with the same access link.</small></p>
<hr>
<h1 class="ar" style="font-size:30px">شكراً لك! ✈️</h1><p class="ar">نسختك من <b>أسرار الطيران</b> جاهزة.</p>
<a class="b ar" href="${portal}">📘 حمّل الكتاب</a>
<ol class="ar"><li>اضغط <b>حمّل الكتاب</b>.</li><li>اكتب <b>الإيميل اللي دفعت فيه</b>، وبيوصلك كود قصير.</li><li>اكتب الكود، وبعدها اضغط على <b>ملف PDF</b> تحت «أسرار الطيران» وحمّله.</li></ol>
<p><small>Problem? / مشكلة؟ <a href="mailto:contact@jetmajlis.com" style="color:#e3c27a">contact@jetmajlis.com</a></small></p>
</main></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
