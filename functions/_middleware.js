// Retire the previous site while keeping its source recoverable.
const legacy = new Set(["directory","aircraft","compare","estimate","airports","markets","insights","careers","glossary","about","contact","submit-listing","methodology","disclaimer"]);
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const arabic = parts[0] === "ar";
  if (arabic && (parts.length === 1 || (parts.length === 2 && parts[1] === "index.html"))) {
    return Response.redirect(new URL("/", url), 301);
  }
  if (legacy.has(parts[arabic ? 1 : 0]?.replace(/\.html$/, ""))) {
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page retired | JetMajlis</title><body style="background:#070d1e;color:#e9ecf4;font:18px system-ui;padding:10vw"><h1>JetMajlis</h1><p>This page belongs to a previous version of our website.</p><p><a style="color:#e3c27a" href="/">Visit the current JetMajlis website</a></p></body></html>', {status:410,headers:{"Content-Type":"text/html; charset=utf-8","X-Robots-Tag":"noindex","Cache-Control":"no-store"}});
  }
  return context.next();
}
