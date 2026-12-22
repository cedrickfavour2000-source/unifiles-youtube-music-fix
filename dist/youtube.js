// UniFiles media plugin API v3. HTTP, URL validation, downloads and playback remain native.
// InnerTube is unofficial. Restricted content is reported, never bypassed.
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const videoId = id => {
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) fail("invalid_path", "YouTube video ID");
};
function text(value) {
  const result = value?.simpleText ?? value?.runs?.map(r => r.text ?? "").join("");
  return result || null;
}
function field(value, key) {
  if (!value || typeof value !== "object") return null;
  if (Object.hasOwn(value, key)) return value[key];
  for (const child of Object.values(value)) {
    const found = field(child, key);
    if (found != null) return found;
  }
  return null;
}
function thumbnail(value) {
  const url = field(value, "thumbnails")?.at(-1)?.url;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}
function duration(value) {
  if (typeof value !== "string" || !/^\d+(?::\d+)+$/.test(value)) return null;
  const ms = value.split(":").reduce((total, part) => total * 60 + Number(part), 0) * 1000;
  return Number.isSafeInteger(ms) ? ms : null;
}
// Signed stream URLs carry their own expiry in seconds. The host needs it in milliseconds.
function expiresAt(url) {
  const seconds = Number(/[?&]expire=(\d+)/.exec(url)?.[1]);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : null;
}
const kindLabels = new Set(["Song", "Video", "Album", "Single", "EP", "Playlist"]);
const isCount = fact => / (?:views|subscribers|plays)$/.test(fact);
const facts = value => (value ?? "").split(/[•·]/).map(part => part.trim()).filter(Boolean);
const isClock = fact => /^\d+(?::\d+)+$/.test(fact);
// The first plain fact is the whole credit: linked runs split "A & B" into separate artists.
function credits(byline, line) {
  const named = facts(line).filter(fact => !kindLabels.has(fact) && !isCount(fact) && !isClock(fact));
  const album = byline?.runs?.find(run => run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith("MPRE"))?.text?.trim() ?? null;
  return { artist: named[0]?.replace(/ - Topic$/, "") ?? null, album };
}
// One display line: no view counts, and no media-kind label on songs.
function displayLine(line, song) {
  const shown = facts(line).filter(fact => !isCount(fact) && !isClock(fact) && !(song && kindLabels.has(fact))).slice(0, 2).map(fact => fact.replace(/ - Topic$/, ""));
  return shown.length ? shown.join(" · ") : null;
}
function renderer(value, source, index) {
  const first = value.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
  const title = text(first) ?? text(value.title);
  if (!title) return null;
  const byline = value.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text ?? value.subtitle;
  let subtitle = text(byline);
  const endpoint = first?.runs?.[0]?.navigationEndpoint ?? value.navigationEndpoint;
  const browse = endpoint?.browseEndpoint?.browseId;
  // Music episode cards navigate to MPED detail pages but carry a stable YouTube video ID.
  const episode = /^MPED[A-Za-z0-9_-]{11}$/.test(browse ?? "") ? browse.slice(4) : null;
  const video = value.playlistItemData?.videoId ?? endpoint?.watchEndpoint?.videoId ?? episode;
  if (episode && subtitle) {
    const parts = subtitle.split("•").map(part => part.trim());
    if (/^(?:\d+\s+(?:hr|min|sec)\s*)+$/.test(parts[0]) && parts.length > 1) subtitle = [...parts.slice(1), parts[0]].join(" • ");
  }
  const id = video ?? browse;
  if (!id) return null;
  const kind = video ? "track" : id.startsWith("UC") ? "artist" : id.startsWith("MPRE") ? "album" : "collection";
  const artwork = thumbnail(value);
  const { artist, album } = credits(byline, subtitle);
  return {
    id: `${id}:${index}`, reference: { sourceInstanceId: source, itemId: id }, title, kind,
    subtitle: displayLine(subtitle, !!video), artist: video || kind === "album" ? artist : null, album: video ? album : null,
    artwork, artworkAspect: artwork?.includes("/hq720.") ? "wide" : "square", playable: !!video, resumePositionMs: 0,
    durationMs: duration(subtitle?.split("•").at(-1)?.trim()) ?? duration(text(value.lengthText)) ?? duration(text(field(value.fixedColumns, "text")))
  };
}
const rowKeys = ["musicResponsiveListItemRenderer", "musicTwoRowItemRenderer", "playlistPanelVideoRenderer"];
function collect(value, source, items, credits = false) {
  if (!value || typeof value !== "object" || items.length >= 500) return;
  for (const key of credits ? rowKeys.slice(0, 2) : rowKeys) {
    const row = value[key];
    if (!row) continue;
    if (!credits) {
      const item = renderer(row, source, items.length);
      if (item) items.push(item);
    } else {
      const byline = row.subtitle ?? row.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text;
      for (const run of byline?.runs ?? []) {
        if (items.length >= 500) break;
        const id = run.navigationEndpoint?.browseEndpoint?.browseId;
        const kind = id?.startsWith("UC") ? "artist" : id?.startsWith("MPRE") ? "album" : null;
        if (!kind || !run.text?.trim() || items.some(i => i.reference.itemId === id)) continue;
        items.push({ id, reference: { sourceInstanceId: source, itemId: id }, title: run.text, kind,
          subtitle: null, artwork: kind === "album" ? thumbnail(row) : null,
          durationMs: null, playable: false, resumePositionMs: 0 });
      }
    }
    return;
  }
  for (const child of Object.values(value)) collect(child, source, items, credits);
}
// Preserve YouTube's shelf titles and ordering without duplicating media entries on the wire.
function collectShelves(value, source, items, sections, offset) {
  if (!value || typeof value !== "object" || items.length >= 500 || sections.length >= 40) return;
  const shelf = value.musicCarouselShelfRenderer ?? value.musicShelfRenderer;
  if (shelf) {
    const title = text(shelf.header?.musicCarouselShelfBasicHeaderRenderer?.title) ?? text(shelf.title);
    const start = items.length;
    collect(shelf.contents, source, items);
    if (items.length > start) sections.push({ title: title ?? "Explore", itemIds: items.slice(start).map((item, i) => `${item.reference.itemId}:${offset + start + i}`) });
    return;
  }
  for (const child of Object.values(value)) collectShelves(child, source, items, sections, offset);
}
// Pure parsers are exported for fixture-based conformance tests using the real runtime.
export function parsePage({ data, sourceInstanceId, parent = null, query = null, cursor = null, offset = 0 }) {
  if (data.error) fail("connection_failed", `YouTube catalog error ${data.error.code}`);
  const items = [];
  const sections = [];
  if (parent === null && query === null) collectShelves(data, sourceInstanceId, items, sections, offset);
  if (!sections.length) collect(data, sourceInstanceId, items);
  if (parent === null && query === null && cursor === null) {
    const start = items.length;
    collect(data, sourceInstanceId, items, true);
    if (sections.length && sections.length < 40 && items.length > start) sections.push({ title: "Artists & albums", itemIds: items.slice(start).map((item, i) => `${item.reference.itemId}:${offset + start + i}`) });
  }
  items.forEach((item, i) => { item.id = `${item.reference.itemId}:${offset + i}`; });
  const token = field(data, "nextContinuationData")?.continuation ?? field(data, "continuationCommand")?.token;
  return { items, sections, nextCursor: token ? JSON.stringify({ parent, query, token, offset: offset + items.length }) : null };
}
export async function browse({ sourceInstanceId, parent = null, query = null, cursor = null }) {
  if (!query?.trim()) query = null;
  const endpoint = query !== null ? "search" : parent?.startsWith("related:") ? "next" : "browse";
  let body, offset = 0;
  if (cursor !== null) {
    if (cursor.length > 32768) fail("invalid_path", "YouTube cursor too large");
    let parsed;
    try { parsed = JSON.parse(cursor); } catch { fail("invalid_path", "Invalid YouTube cursor"); }
    if (!parsed || parsed.parent !== parent || parsed.query !== query) fail("invalid_path", "YouTube cursor belongs to another query");
    offset = parsed.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || typeof parsed.token !== "string") fail("invalid_path", "YouTube pagination limit");
    body = { continuation: parsed.token };
  } else if (query !== null) {
    if (query.length > 1000) fail("invalid_path", "Search query too long");
    body = { query };
  } else if (parent?.startsWith("related:")) {
    const id = parent.slice(8); videoId(id);
    body = { videoId: id, playlistId: `RDAMVM${id}` };
  } else {
    const id = parent ?? "FEmusic_explore";
    if (id.length > 512 || !/^[A-Za-z0-9_-]*$/.test(id)) fail("invalid_path", "YouTube collection ID");
    body = { browseId: id };
  }
  body.context = { client: { clientName: "WEB_REMIX", clientVersion: "1.20261028.01.00", hl: "en", gl: "US" } };
  const data = await host.http.json({ url: `https://music.youtube.com/youtubei/v1/${endpoint}`, method: "POST",
    headers: { "Content-Type": "application/json", "Origin": "https://music.youtube.com" }, body: JSON.stringify(body) });
  const page = parsePage({ data, sourceInstanceId, parent, query, cursor, offset });
  if (parent === null && query === null && cursor === null && page.items.length <= 498) {
    const links = [["FEmusic_charts", "Charts"], ["FEmusic_new_releases_videos", "New music videos"]].map(([id, title]) => ({
      id: `navigation:${id}`, reference: {sourceInstanceId, itemId: id}, title, kind: "collection", subtitle: null,
      artwork: null, durationMs: null, playable: false, resumePositionMs: 0
    }));
    page.items.unshift(...links);
    page.sections.unshift({title: "Explore", itemIds: links.map(item => item.id)});
  }
  return page;
}
export function parsePlayback({ data }) {
  const status = data.playabilityStatus?.status;
  if (status === "LOGIN_REQUIRED") fail("authentication_failed", "YouTube requires sign-in for this item or network");
  if (status !== "OK") fail("unsupported", "This YouTube item is unavailable for playback");
  const audio = (data.streamingData?.adaptiveFormats ?? []).filter(f => f.mimeType?.startsWith("audio/mp4") && typeof f.url === "string" && f.audioTrack?.audioIsDefault !== false);
  let format = audio.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  if (!format) format = (data.streamingData?.formats ?? []).filter(f => typeof f.url === "string" && typeof f.audioQuality === "string" && f.mimeType?.startsWith("video/mp4") && f.mimeType.includes("mp4a.")).sort((a, b) => (a.bitrate ?? Number.MAX_SAFE_INTEGER) - (b.bitrate ?? Number.MAX_SAFE_INTEGER))[0];
  if (!format) fail("unsupported", "YouTube did not provide a supported direct audio stream");
  const seconds = data.videoDetails?.lengthSeconds;
  const ms = typeof seconds === "string" && /^\d+$/.test(seconds) ? Number(seconds) * 1000 : null;
  return { url: format.url, mimeType: format.mimeType.split(";")[0],
    durationMs: Number.isSafeInteger(ms) ? ms : null, canDownload: true, expiresAt: expiresAt(format.url) };
}
// Patched by cedrickfavour2000-source (2026-12-22): YouTube stopped returning direct
// audio URLs to the plain ANDROID client. Try several InnerTube clients in turn.
const PLAYER_CLIENTS = [
  { ua: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    client: { clientName: "ANDROID_VR", clientVersion: "1.65.10", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L" } },
  { ua: "com.google.ios.youtube/21.02.3 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
    client: { clientName: "IOS", clientVersion: "21.02.3", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2.22D82" } },
  { ua: "com.google.android.youtube/21.02.35 (Linux; U; Android 11) gzip",
    client: { clientName: "ANDROID", clientVersion: "21.02.35", androidSdkVersion: 30, osName: "Android", osVersion: "11" } },
  { ua: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
    client: { clientName: "TVHTML5_SIMPLY", clientVersion: "1.0" } },
];
async function fetchPlayer(itemId, entry) {
  return host.http.json({ url: "https://www.youtube.com/youtubei/v1/player", method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": entry.ua },
    body: JSON.stringify({ context: { client: { ...entry.client, hl: "en", gl: "US" } }, videoId: itemId, contentCheckOk: true, racyCheckOk: true }) });
}
function hlsFallback(data) {
  const url = data?.streamingData?.hlsManifestUrl;
  if (data?.playabilityStatus?.status !== "OK" || typeof url !== "string") return null;
  const seconds = data.videoDetails?.lengthSeconds;
  const ms = typeof seconds === "string" && /^\d+$/.test(seconds) ? Number(seconds) * 1000 : null;
  return { url, mimeType: "application/x-mpegURL", durationMs: Number.isSafeInteger(ms) ? ms : null, canDownload: false, expiresAt: null };
}
async function resolveWithFallback(itemId, parse) {
  let lastError = null, hls = null, firstOk = null;
  for (const entry of PLAYER_CLIENTS) {
    let data;
    try { data = await fetchPlayer(itemId, entry); } catch (error) { lastError = error; continue; }
    if (!firstOk && data?.playabilityStatus?.status === "OK") firstOk = data;
    try { return parse(data); } catch (error) { lastError = error; if (!hls) hls = hlsFallback(data); }
  }
  if (hls) return hls;
  throw lastError ?? new Error("YouTube playback failed");
}
async function firstPlayableData(itemId) {
  let last = null;
  for (const entry of PLAYER_CLIENTS) {
    try { const data = await fetchPlayer(itemId, entry); last = data; if (data?.playabilityStatus?.status === "OK") return data; } catch (e) { last = last; }
  }
  return last ?? {};
}
export async function resolve({ itemId, options = {} }) {
  if (options.mode && options.mode !== "audio") fail("unsupported", "This source supports audio playback");
  videoId(itemId);
  return resolveWithFallback(itemId, data => parsePlayback({ data }));
}

export async function related({sourceInstanceId, itemId, cursor = null}) {
  return browse({sourceInstanceId, parent: `related:${itemId}`, cursor});
}
