// server/footage.ts
var UA = "JetMajlisOps/1.0 (private footage finder; contact hasan@jetmajlis.com)";
var TIMEOUT = 8e3;
var https = (s) => typeof s === "string" && /^https:\/\//.test(s) ? s : "";
var strip = (s) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function pexels(q, kind, vertical, key) {
  const o = vertical ? "&orientation=portrait" : "";
  if (kind === "video") {
    const d2 = await getJson(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=20${o}`, { Authorization: key });
    return (d2.videos ?? []).map((v) => {
      const files = (v.video_files ?? []).filter((f) => f.file_type === "video/mp4" && https(f.link));
      const best = files.filter((f) => (f.height ?? 0) <= 1920 && (f.width ?? 0) <= 1920).sort((a, b) => b.height * b.width - a.height * a.width)[0] ?? files[0];
      const small = files.sort((a, b) => a.height * a.width - b.height * b.width).find((f) => (f.height ?? 0) >= 360) ?? best;
      if (!best) return null;
      return {
        provider: "pexels",
        kind,
        id: String(v.id),
        title: strip(v.url?.split("/").filter(Boolean).pop()?.replace(/-\d+$/, "").replace(/-/g, " ")) || "Pexels video",
        page_url: https(v.url),
        file_url: best.link,
        preview_url: small.link,
        thumb_url: https(v.image),
        width: v.width,
        height: v.height,
        duration: v.duration ?? null,
        license: "Pexels License (free, no attribution required)",
        license_url: "https://www.pexels.com/license/",
        author: strip(v.user?.name),
        attribution: `Video by ${strip(v.user?.name)} on Pexels`
      };
    }).filter(Boolean);
  }
  const d = await getJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=24${o}`, { Authorization: key });
  return (d.photos ?? []).map((p) => ({
    provider: "pexels",
    kind,
    id: String(p.id),
    title: strip(p.alt) || "Pexels photo",
    page_url: https(p.url),
    file_url: https(p.src?.original),
    preview_url: https(p.src?.large),
    thumb_url: https(p.src?.medium),
    width: p.width,
    height: p.height,
    duration: null,
    license: "Pexels License (free, no attribution required)",
    license_url: "https://www.pexels.com/license/",
    author: strip(p.photographer),
    attribution: `Photo by ${strip(p.photographer)} on Pexels`
  }));
}
async function pixabay(q, kind, vertical, key) {
  const base = kind === "video" ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/";
  const o = vertical && kind === "photo" ? "&orientation=vertical" : "";
  const d = await getJson(`${base}?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q.slice(0, 100))}&per_page=24&safesearch=true${kind === "photo" ? "&image_type=photo" : ""}${o}`);
  return (d.hits ?? []).map((h) => {
    const lic = { license: "Pixabay Content License (free, no attribution required)", license_url: "https://pixabay.com/service/license-summary/", author: strip(h.user), page_url: https(h.pageURL) };
    if (kind === "video") {
      const v = h.videos ?? {};
      const best = v.large?.url ? v.large : v.medium?.url ? v.medium : v.small;
      const small = v.small?.url ? v.small : best;
      if (!best?.url) return null;
      return {
        provider: "pixabay",
        kind,
        id: String(h.id),
        title: strip(h.tags) || "Pixabay video",
        file_url: https(best.url),
        preview_url: https(small.url),
        thumb_url: https(best.thumbnail) || https(small.thumbnail),
        width: best.width,
        height: best.height,
        duration: h.duration ?? null,
        ...lic,
        attribution: `Video by ${strip(h.user)} on Pixabay`
      };
    }
    return {
      provider: "pixabay",
      kind,
      id: String(h.id),
      title: strip(h.tags) || "Pixabay photo",
      file_url: https(h.largeImageURL),
      preview_url: https(h.webformatURL),
      thumb_url: https(h.webformatURL),
      width: h.imageWidth,
      height: h.imageHeight,
      duration: null,
      ...lic,
      attribution: `Photo by ${strip(h.user)} on Pixabay`
    };
  }).filter(Boolean);
}
async function wikimedia(q, kind) {
  const filter = kind === "video" ? "filetype:video" : "filetype:bitmap";
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=24&gsrsearch=${encodeURIComponent(`${q} ${filter}`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=480`;
  const d = await getJson(u);
  const pages = Object.values(d.query?.pages ?? {});
  return pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((p) => {
    const ii = p.imageinfo?.[0];
    if (!ii) return null;
    const m = ii.extmetadata ?? {};
    const lic = strip(m.LicenseShortName?.value) || "See source page";
    if (/fair use|non-free/i.test(lic)) return null;
    const author = strip(m.Artist?.value) || "Wikimedia Commons contributor";
    return {
      provider: "wikimedia",
      kind,
      id: String(p.pageid),
      title: strip(m.ObjectName?.value) || strip(p.title).replace(/^File:/, ""),
      page_url: https(ii.descriptionurl),
      file_url: https(ii.url),
      preview_url: kind === "video" ? https(ii.url) : https(ii.thumburl) || https(ii.url),
      thumb_url: https(ii.thumburl),
      width: ii.width,
      height: ii.height,
      duration: ii.duration ? Number(ii.duration) : null,
      license: lic,
      license_url: https(m.LicenseUrl?.value) || null,
      author,
      attribution: `${author}, ${lic}, via Wikimedia Commons`
    };
  }).filter(Boolean);
}
async function openverse(q, vertical) {
  const d = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license_type=commercial&page_size=24${vertical ? "&aspect_ratio=tall" : ""}`);
  return (d.results ?? []).map((r) => ({
    provider: "openverse",
    kind: "photo",
    id: String(r.id),
    title: strip(r.title) || "Openverse image",
    page_url: https(r.foreign_landing_url),
    file_url: https(r.url),
    preview_url: https(r.thumbnail),
    thumb_url: https(r.thumbnail),
    width: r.width ?? 0,
    height: r.height ?? 0,
    duration: null,
    license: `CC ${String(r.license ?? "").toUpperCase()} ${r.license_version ?? ""}`.trim(),
    license_url: https(r.license_url) || null,
    author: strip(r.creator) || "Unknown",
    attribution: strip(r.attribution) || `${strip(r.creator)} via ${strip(r.source)}`
  })).filter((h) => h.file_url && h.thumb_url);
}
async function searchFootage(params, keys) {
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return { status: 400, data: { error: "Type at least 2 characters" } };
  const kind = params.get("kind") === "photo" ? "photo" : "video";
  const vertical = params.get("vertical") === "1";
  const jobs = [];
  if (keys.PEXELS_API_KEY) jobs.push(["pexels", pexels(q, kind, vertical, keys.PEXELS_API_KEY)]);
  if (keys.PIXABAY_API_KEY) jobs.push(["pixabay", pixabay(q, kind, vertical, keys.PIXABAY_API_KEY)]);
  jobs.push(["wikimedia", wikimedia(q, kind)]);
  if (kind === "photo") jobs.push(["openverse", openverse(q, vertical)]);
  const settled = await Promise.allSettled(jobs.map((j) => j[1]));
  const errors = {};
  let hits = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") hits = hits.concat(s.value);
    else errors[jobs[i][0]] = String(s.reason?.message ?? s.reason).slice(0, 80);
  });
  hits = hits.filter((h) => h.file_url && h.thumb_url);
  if (vertical) hits = hits.filter((h) => !h.width || !h.height || h.height >= h.width * 0.95 || h.provider === "pexels");
  const by = /* @__PURE__ */ new Map();
  for (const h of hits) by.set(h.provider, [...by.get(h.provider) ?? [], h]);
  const out = [];
  for (let i = 0; out.length < hits.length; i++) for (const arr of by.values()) if (arr[i]) out.push(arr[i]);
  return { status: 200, data: { q, kind, results: out.slice(0, 60), providers: { pexels: !!keys.PEXELS_API_KEY, pixabay: !!keys.PIXABAY_API_KEY, wikimedia: true, openverse: kind === "photo" }, errors } };
}
function heuristicQueries(script, title) {
  const shots = [...script.matchAll(/SHOT:\s*(.+)/g)].map((m) => m[1]);
  const vocab = [
    [/business jet|private jet|gulfstream/i, "private jet takeoff"],
    [/airliner|jumbo|a380|777/i, "airliner takeoff"],
    [/climb/i, "airplane climbing"],
    [/contrail/i, "contrails sky"],
    [/cloud/i, "jet above clouds"],
    [/fuel/i, "aircraft refueling"],
    [/cabin|asleep|night/i, "airplane cabin night"],
    [/seat-back|screen|moving map/i, "in flight map screen"],
    [/cockpit|flight computer/i, "cockpit display"],
    [/dubai/i, "Dubai skyline aerial"],
    [/satellite|map/i, "earth from above"],
    [/wing/i, "airplane wing flight"]
  ];
  const text = `${title}
${shots.join("\n")}`;
  const out = vocab.filter(([re]) => re.test(text)).map(([, q]) => q);
  return [...new Set(out)].slice(0, 8);
}
async function suggestQueries(ai, script, title) {
  const fallback = heuristicQueries(script, title);
  if (!ai || !script.trim()) return fallback;
  try {
    const r = await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: 'You turn a video shot list into stock footage search terms. Reply with ONLY a JSON array of 6 to 8 strings. Each is 2-4 plain English words describing something a camera can film (e.g. "private jet takeoff", "airplane cabin night"). No graphics, maps, charts or text overlays, because those are made separately.' },
        { role: "user", content: `Title: ${title}

${script.slice(0, 6e3)}` }
      ],
      max_tokens: 200
    });
    const txt = String(r?.response ?? r?.result?.response ?? "");
    const arr = JSON.parse(txt.slice(txt.indexOf("["), txt.lastIndexOf("]") + 1));
    const clean = (Array.isArray(arr) ? arr : []).map((s) => String(s).replace(/[^\p{L}\p{N} '-]/gu, "").trim().slice(0, 60)).filter((s) => s.length > 2);
    return clean.length ? [...new Set(clean)].slice(0, 8) : fallback;
  } catch {
    return fallback;
  }
}
export {
  heuristicQueries,
  searchFootage,
  suggestQueries
};
