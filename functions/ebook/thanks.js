// GET /ebook/thanks?session_id=... -> confirms payment and shows the download button.
import { paidSession, page, MAX_AGE_DAYS } from '../../ebook-lib/shared.js';

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('session_id');
  const session = await paidSession(env, id);
  if (!session) return page('Purchase not found', '<h1>We couldn\'t find that purchase</h1><p>If you just paid, wait a few seconds and refresh. Still stuck? Email <a href="mailto:jetmajlis@gmail.com" style="color:#e3bd70">jetmajlis@gmail.com</a> with your receipt.</p>', 404);
  const link = '/ebook/download?session_id=' + encodeURIComponent(id);
  return page('Thank you', `<h1>Thank you! ✈️</h1><p class="ar">شكراً لك! كتابك جاهز.</p><p>Your copy of <b>Flight Secrets</b> is ready.</p><a class="button" href="${link}">Download the PDF</a><p><small>Bookmark this page: your download link works for ${MAX_AGE_DAYS} days. Your Stripe receipt was sent to your email.</small></p>`);
}
