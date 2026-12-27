const JTV_M3U =
  'https://raw.githubusercontent.com/maybetv/jojo/refs/heads/main/jin.m3u';

const JTV_PLUS =
  'https://jtv-plus.jijenoh451.workers.dev/stream/data.json';

const MIRROR =
  'https://raw.githubusercontent.com/sanju-github24/m3u8-player/refs/heads/main/feeds/';

const BROWSERISH = {
  accept: '*/*',
  'accept-language': 'en-GB,en;q=0.6',
  origin: 'https://binge-jiotv.pages.dev',
  referer: 'https://binge-jiotv.pages.dev/',
  'sec-fetch-dest': 'empty',
  'sec-fetch-mode': 'cors',
  'sec-fetch-site': 'cross-site',
  'sec-ch-ua':
    '"Brave";v="149", "Chromium";v="149", "Not)A;Brand";v="24"',
  'sec-ch-ua-mobile': '?1',
  'sec-ch-ua-platform': '"Android"',
  'sec-gpc': '1',
  'user-agent':
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36',
  priority: 'u=1, i',
};

const SOURCES = [
  [
    'jin.m3u',
    JTV_M3U,
    {
      accept: 'text/plain',
      'user-agent': 'player.html/1.0',
    },
  ],
  [
    'mirror',
    MIRROR + 'jin.m3u',
    {
      accept: 'text/plain',
      'user-agent': 'player.html/1.0',
    },
  ],
  ['jtv-plus', JTV_PLUS, BROWSERISH],
];

const SNAPSHOT_KEY = 'feed-snapshot';

const SONY_JSON =
  'https://raw.githubusercontent.com/sportlive18/Sonyliv-Playlist-Autoupdate/refs/heads/main/sonyliv.json';

const SONY_SOURCES = [
  SONY_JSON,
  'https://raw.githubusercontent.com/drmlive/sliv-live-events/refs/heads/main/sonyliv.json',
  MIRROR + 'sonyliv.json',
];

const FANCODE_SOURCES = [
  'https://raw.githubusercontent.com/sportlive18/Fancode-New-Auto-Update/refs/heads/main/fancode.json',
  'https://raw.githubusercontent.com/doctor-8trange/zyphx8/refs/heads/main/data/fancode.json',
  MIRROR + 'fancode.json',
];

const WILLOW_JSON =
  'https://raw.githubusercontent.com/sportlive18/Willow-Cricbuzz-Prime-Video-Sport-Live-Event-Auto-Updated-Playlist/refs/heads/main/willow.json';

const HOTSTAR_M3U =
  'https://raw.githubusercontent.com/sportlive18/sportlink-update/refs/heads/main/tstar.m3u';

const PRIME_JSON =
  'https://raw.githubusercontent.com/sportlive18/Willow-Cricbuzz-Prime-Video-Sport-Live-Event-Auto-Updated-Playlist/refs/heads/main/primesport.json';

const CRICKET_JSON =
  'https://raw.githubusercontent.com/dilzyking/allrounderlive/refs/heads/main/api/cricket.json';

const SPORTS_JSON =
  'https://raw.githubusercontent.com/dilzyking/allrounder2.0/refs/heads/main/api/sports.json';

const PV_SERVER_ORDER = [
  'Cloudfront Server 1',
  'Amazon Server',
  'Fastly Server',
  'Fistly Server',
  'Cloudfront Server 2',
  'Akamai Server',
  'Original Server',
];

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: cors(),
      });
    }

    const reqUrl = new URL(request.url);
    const feed = reqUrl.searchParams.get('feed');

    if (feed === 'sonyliv') return handleSonyFeed();
    if (feed === 'fancode') return handleFancodeFeed();
    if (feed === 'willow') return handleWillowFeed();
    if (feed === 'hotstar') return handleHotstarFeed();
    if (feed === 'prime') return handlePrimeFeed();
    if (feed === 'cricket') return handleCricketFeed();
    if (feed === 'sports') return handleSportsFeed();
    if (feed === 'jtv-resolve') return handleJtvResolve(reqUrl);
    if (feed === 'tmdb') return handleTmdbFeed(reqUrl);

    if (reqUrl.searchParams.has('url')) {
      return handleProxy(request, reqUrl, ctx);
    }

    return handleFeed(env, ctx);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshSnapshot(env));
  },
};

// FETCH HELPERS

function fetchFresh(url, headers) {
  const bust =
    url +
    (url.includes('?') ? '&' : '?') +
    '_=' +
    Date.now();

  return fetch(bust, {
    headers,
    cache: 'no-store',
  });
}

async function fetchMirrored(file, upstream, headers) {
  let last = null;

  for (const url of [upstream, MIRROR + file]) {
    try {
      const res = await fetchFresh(url, headers);
      last = res;

      if (!res.ok) continue;

      const text = await res.clone().text();

      if (!text || text.trim().startsWith('<')) {
        continue;
      }

      return res;
    } catch {
      // Try the next source.
    }
  }

  return last || fetchFresh(upstream, headers);
}

// JIOTV FEED

async function loadSource(name, url, headers) {
  const res = await fetchFresh(url, headers);
  const text = await res.text();

  if (!res.ok || text.trim().startsWith('<')) {
    throw new Error(
      `HTTP ${res.status}, ${text.slice(0, 120)}`
    );
  }

  if (text.trimStart().startsWith('#EXTM3U') || /^#EXTM3U\b/m.test(text.slice(0, 512))) {
    return finishRows(parseJtvM3u(text));
  }

  const parsed = JSON.parse(text);

  const rows = Array.isArray(parsed)
    ? parsed
    : parsed && Array.isArray(parsed.channels)
      ? parsed.channels
      : parsed && typeof parsed === 'object'
        ? Object.values(parsed)
        : [];

  return finishRows(rows);
}

function finishRows(rows) {
  const normalized = rows
    .map(normalize)
    .filter(ch => ch.channel_id && ch.channel_url);

  if (!normalized.length) {
    throw new Error('parsed 0 channels');
  }

  return normalized;
}

// The display name is what follows the attributes, not what follows the first
// comma: logo URLs carry commas of their own (".../w_450,h_253/...").
function extinfName(line) {
  const tail = line.slice(line.lastIndexOf('"') + 1);
  const name = tail.slice(tail.indexOf(',') + 1).trim();

  return name || (/tvg-name="([^"]*)"/.exec(line) || [, ''])[1].trim();
}

// Turn a JioTV M3U (KODIPROP keys, cookie in stream_headers) into rows of
// the same shape the JSON feeds give, so normalize() handles both.
function parseJtvM3u(text) {
  const rows = [];
  let cur = null;

  for (const raw of text.split('\n')) {
    const line = raw.trim();

    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      const attr = name =>
        (new RegExp(name + '="([^"]*)"').exec(line) || [, ''])[1];

      cur = {
        id: attr('tvg-id'),
        name: extinfName(line),
        logo: attr('tvg-logo'),
        group: attr('group-title').replace(/^Sportlink\s*I\s*/i, ''),
        keyId: '',
        key: '',
        licenseUrl: '',
        ua: '',
        cookie: '',
      };

      continue;
    }

    if (!cur) continue;

    if (line.includes('license_key=')) {
      const rawLic = (line.split('license_key=')[1] || '').trim();
      if (/^https?:\/\//i.test(rawLic)) {
        cur.licenseUrl = rawLic;
      } else {
        // Some entries repeat the pair, comma-separated; the first is enough.
        const [kid = '', key = ''] = rawLic.split(',')[0].split(':');
        cur.keyId = kid.trim();
        cur.key = key.trim();
      }
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:http-user-agent=')) {
      cur.ua = line.slice('#EXTVLCOPT:http-user-agent='.length).trim();
      continue;
    }

    if (!cur.cookie) {
      const m = /__hdnea__=[^&"\s]+/.exec(line);
      if (m) cur.cookie = m[0];
    }

    if (line.startsWith('#')) continue;

    cur.url = line;
    rows.push(cur);
    cur = null;
  }

  return rows;
}

async function handleFeed(env, ctx) {
  const errors = [];

  for (const [name, url, headers] of SOURCES) {
    try {
      const channels = await loadSource(name, url, headers);

      const saved = saveSnapshot(env, channels);

      if (ctx && ctx.waitUntil) {
        ctx.waitUntil(saved);
      } else {
        await saved;
      }

      return json(channels, 200, {
        'X-Feed-Source': name,
      });
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  }

  const snap = await readSnapshot(env);

  if (snap) {
    return json(snap.channels, 200, {
      'X-Feed-Source': 'snapshot',
      'X-Snapshot-Age-Seconds': String(
        Math.round((Date.now() - snap.at) / 1000)
      ),
    });
  }

  return json(
    {
      error: 'no_feed',
      tried: errors,
    },
    502
  );
}

async function saveSnapshot(env, channels) {
  if (!env || !env.JTV_CACHE) return;

  await env.JTV_CACHE.put(
    SNAPSHOT_KEY,
    JSON.stringify({
      at: Date.now(),
      channels,
    })
  ).catch(() => { });
}

async function readSnapshot(env) {
  if (!env || !env.JTV_CACHE) return null;

  try {
    const raw = await env.JTV_CACHE.get(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function refreshSnapshot(env) {
  for (const [name, url, headers] of SOURCES) {
    try {
      const channels = await loadSource(name, url, headers);

      if (env && env.JTV_CACHE) {
        await env.JTV_CACHE.put(
          SNAPSHOT_KEY,
          JSON.stringify({
            at: Date.now(),
            channels,
          })
        );
      }

      return;
    } catch {
      // Try the next source.
    }
  }
}

// NORMALIZE THE SOURCE JSON

function cleanValue(value) {
  if (value == null) return '';

  const text = String(value).trim();

  return /^(null|undefined)$/i.test(text) ? '' : text;
}

function normalize(ch) {
  if (!ch || typeof ch !== 'object') {
    return {};
  }

  let url = cleanValue(
    ch.channel_url || ch.stream_url || ch.url
  );

  let cookie = cleanValue(ch.cookie);

  const q = url.indexOf('?');

  if (q !== -1) {
    const hash = url.indexOf('#', q);
    const end = hash === -1 ? url.length : hash;
    const query = url.slice(q + 1, end);

    const inline = new URLSearchParams(query).get(
      '__hdnea__'
    );

    if (!cookie && inline) {
      cookie = '__hdnea__=' + inline;
    }

    // Move only the matching token into the cookie field.
    // Preserve other query parameters and their encoding.
    if (/__hdnea__=/.test(cookie) && inline) {
      const remaining = query
        .split('&')
        .filter(part => {
          try {
            return (
              decodeURIComponent(part.split('=')[0]) !==
              '__hdnea__'
            );
          } catch {
            return true;
          }
        })
        .join('&');

      url =
        url.slice(0, q) +
        (remaining ? '?' + remaining : '') +
        url.slice(end);
    }
  }

  const expiry =
    tokenExpiry(cookie) ||
    cleanValue(ch.expire_time) ||
    '0';

  const license_url = cleanValue(ch.licenseUrl || ch.license_url);
  const user_agent = cleanValue(ch.ua || ch.user_agent);

  return {
    channel_id: cleanValue(ch.channel_id ?? ch.id),
    channel_name:
      cleanValue(ch.channel_name || ch.name) ||
      'Unknown Channel',
    channel_logo: cleanValue(ch.channel_logo || ch.logo),
    channel_url: url,
    channel_group: cleanValue(
      ch.group || ch.channel_group || ch.category || ch.catogry
    ),
    keyId: cleanValue(ch.keyId || ch.key_id),
    key: cleanValue(ch.key),
    cookie,
    ...(license_url ? { license_url } : {}),
    ...(user_agent ? { user_agent } : {}),
    expire_time: expiry,
    token_expired:
      Number(expiry) > 0
        ? Number(expiry) <= Date.now() / 1000
        : null,
  };
}

function tokenExpiry(cookie) {
  const match = /(?:^|[=~&?])exp=(\d+)/.exec(
    cookie || ''
  );

  return match ? match[1] : '';
}

// RESPONSE HELPERS

function json(body, status, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors(),
      ...extra,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers':
      'X-Feed-Source, X-Snapshot-Age-Seconds, X-Feed-Updated, X-Channel-Count, X-Proxy-Upstream',
  };
}

// ALLROUNDER CRICKET FEED

function cricketServer(s) {
  if (!s || typeof s !== 'object') return null;
  const url = cleanValue(s.url);
  if (!/^https?:\/\//i.test(url)) return null;

  const rawKey = cleanValue(s.key);
  const [kid = '', key = ''] = rawKey.includes(':') ? rawKey.split(':') : ['', ''];
  const rawType = cleanValue(s.type).toLowerCase();
  const type = rawType === 'dash' || /\.mpd(\?|$)/i.test(url) ? 'dash' : 'hls';

  return {
    name: cleanValue(s.title) || (type === 'dash' ? 'DASH' : 'HLS'),
    url,
    type,
    keyId: kid.trim(),
    key: key.trim(),
  };
}

function cricketShape(m) {
  const ev = (m && typeof m.event === 'object' && m.event) || {};
  const servers = (Array.isArray(m?.dashStreams) ? m.dashStreams : [])
    .map(cricketServer)
    .filter(Boolean);
  const primary = servers[0] || null;

  return {
    id: cleanValue(m?.id ?? m?.slug ?? m?.title),
    name: cleanValue(m?.title || ev.name),
    event: cleanValue(ev.name),
    category: cleanValue(m?.cat || ev.category || 'Cricket'),
    lang: '',
    start: cleanValue(ev.startTimeIST || ev.startTimeUTC || ''),
    poster: cleanValue(ev.logo || ev.teamAFlag || ev.teamBFlag || ''),
    logo: cleanValue(ev.logo || ''),
    url: primary ? primary.url : '',
    type: primary ? primary.type : '',
    keyId: primary ? primary.keyId : '',
    key: primary ? primary.key : '',
    servers,
  };
}

async function handleCricketFeed() {
  try {
    const res = await fetchMirrored('cricket.json', CRICKET_JSON, {
      accept: 'application/json',
      'user-agent': 'player.html/1.0',
    });

    if (!res.ok) {
      return json(
        {
          error: 'cricket_feed',
          status: res.status,
        },
        502
      );
    }

    const parsed = JSON.parse(await res.text());
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.matches)
        ? parsed.matches
        : [];

    const isLive = m => String(m?.status || '').trim().toLowerCase() === 'live';
    const isEnded = m => /^(ended|completed|finished|closed)$/i.test(String(m?.status || '').trim());

    const live = rows
      .filter(isLive)
      .map(cricketShape)
      .filter(m => m.id && m.url);

    const upcoming = rows
      .filter(m => !isLive(m) && !isEnded(m))
      .map(cricketShape)
      .filter(m => m.id)
      .map(m => ({
        ...m,
        url: '',
        type: '',
        keyId: '',
        key: '',
        servers: [],
      }));

    return json(
      { live, upcoming },
      200,
      {
        'X-Feed-Source': 'cricket.json',
        'X-Feed-Updated': new Date().toISOString(),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'cricket_feed',
        message: e.message,
      },
      502
    );
  }
}

// ALLROUNDER 2.0 SPORTS CHANNELS FEED

function parseSportsKeys(rawKey, rawKeyId) {
  const clearKeys = {};
  const entries = Array.isArray(rawKey) ? rawKey : [rawKey];

  for (const item of entries) {
    const text = cleanValue(item);
    if (!text) continue;
    if (text.includes(':')) {
      const [kid = '', k = ''] = text.split(':');
      const nk = kid.replace(/-/g, '').toLowerCase().trim();
      const nv = k.replace(/-/g, '').toLowerCase().trim();
      if (nk && nv) clearKeys[nk] = nv;
    } else {
      const nk = cleanValue(rawKeyId).replace(/-/g, '').toLowerCase().trim();
      const nv = text.replace(/-/g, '').toLowerCase().trim();
      if (nk && nv) clearKeys[nk] = nv;
    }
  }

  const pairs = Object.entries(clearKeys);
  return {
    clearKeys,
    keyId: pairs.length ? pairs[0][0] : '',
    key: pairs.length ? pairs[0][1] : '',
  };
}

function sportsChannelShape(ch) {
  if (!ch || typeof ch !== 'object') return null;

  const base = normalize({
    ...ch,
    key_id: null,
    key: '',
    group: ch.group || ch.channel_group || ch.category || 'Sports',
  });
  if (!base.channel_id || !base.channel_url) return null;

  const { clearKeys, keyId, key } = parseSportsKeys(ch.key, ch.keyId || ch.key_id);
  const cookie = base.cookie || cleanValue(ch.cookie);
  const expiry =
    tokenExpiry(cookie) ||
    cleanValue(ch.cookie_expire ?? ch.expire_time) ||
    '0';

  return {
    ...base,
    channel_group: base.channel_group || 'Sports',
    keyId,
    key,
    clearKeys,
    cookie,
    expire_time: expiry,
    token_expired:
      Number(expiry) > 0
        ? Number(expiry) <= Date.now() / 1000
        : null,
  };
}

async function handleSportsFeed() {
  try {
    const res = await fetchMirrored('sports.json', SPORTS_JSON, {
      accept: 'application/json',
      'user-agent': 'player.html/1.0',
    });

    if (!res.ok) {
      return json(
        {
          error: 'sports_feed',
          status: res.status,
        },
        502
      );
    }

    const parsed = JSON.parse(await res.text());
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.channels)
        ? parsed.channels
        : [];

    const channels = rows.map(sportsChannelShape).filter(Boolean);
    if (!channels.length) {
      return json(
        { error: 'sports_feed', message: '0 channels' },
        502
      );
    }

    return json(
      {
        updated: cleanValue(parsed?.last_updated),
        channels,
      },
      200,
      {
        'X-Feed-Source': 'sports.json',
        'X-Feed-Updated': cleanValue(parsed?.last_updated) || new Date().toISOString(),
        'X-Channel-Count': String(channels.length),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'sports_feed',
        message: e.message,
      },
      502
    );
  }
}

function b64urlToHex(b64) {
  const norm = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(pad);
  let hex = '';
  for (let i = 0; i < bin.length; i++) {
    hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return hex.toLowerCase();
}

async function handleJtvResolve(reqUrl) {
  const streamUrl = cleanValue(reqUrl.searchParams.get('url'));
  const licenseUrl = cleanValue(reqUrl.searchParams.get('license'));
  const ua =
    cleanValue(reqUrl.searchParams.get('ua')) ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0';

  if (!/^https?:\/\//i.test(streamUrl)) {
    return json({ error: 'missing_url' }, 400);
  }

  try {
    const streamTask = fetch(streamUrl, {
      redirect: 'manual',
      headers: { 'User-Agent': ua, Accept: '*/*' },
    }).then(async res => {
      const loc = res.headers.get('location');
      let finalUrl = res.url || streamUrl;
      let ok = res.ok;
      if (res.status >= 300 && res.status < 400 && loc) {
        finalUrl = new URL(loc, streamUrl).toString();
        ok = true;
      }
      await res.body?.cancel().catch(() => {});
      return { ok, status: res.status, finalUrl };
    });

    const licenseTask = /^https?:\/\//i.test(licenseUrl)
      ? fetch(licenseUrl, {
          method: 'POST',
          headers: { 'User-Agent': ua, 'Content-Type': 'application/json' },
          body: '{"kids":[],"type":"temporary"}',
        })
          .then(async res => (res.ok ? res.json() : null))
          .catch(() => null)
      : Promise.resolve(null);

    const [streamInfo, licJson] = await Promise.all([streamTask, licenseTask]);
    if (!streamInfo.ok) {
      return json(
        { error: 'jtv_stream', status: streamInfo.status },
        502
      );
    }

    let finalUrl = streamInfo.finalUrl || streamUrl;
    let cookie = '';
    try {
      const u = new URL(finalUrl);
      const tok = u.searchParams.get('__hdnea__');
      if (tok) cookie = '__hdnea__=' + tok;
    } catch {
      // Keep original url.
    }

    const clearKeys = {};
    if (licJson && Array.isArray(licJson.keys)) {
      for (const k of licJson.keys) {
        if (k && k.kid && k.k) {
          const hk = b64urlToHex(k.kid);
          const hv = b64urlToHex(k.k);
          if (hk && hv) clearKeys[hk] = hv;
        }
      }
    }
    const pairs = Object.entries(clearKeys);

    return json({
      url: finalUrl,
      cookie,
      clearKeys,
      keyId: pairs.length ? pairs[0][0] : '',
      key: pairs.length ? pairs[0][1] : '',
      ua,
    });
  } catch (e) {
    return json({ error: 'jtv_resolve', message: e.message }, 502);
  }
}

// HLS PROXY

async function handleProxy(request, reqUrl, ctx) {
  const target = reqUrl.searchParams.get('url');

  let targetUrl;

  try {
    targetUrl = new URL(target);
  } catch {
    return new Response('Invalid url', {
      status: 400,
      headers: cors(),
    });
  }

  const cookie = reqUrl.searchParams.get('cookie') || '';
  const ref = reqUrl.searchParams.get('ref') || '';
  const ua = reqUrl.searchParams.get('ua') || '';
  const noref = reqUrl.searchParams.get('noref') === '1';
  const method = (request?.method || 'GET').toUpperCase();
  const rangeHdr = request?.headers?.get('range') || '';
  const looksPlaylist = /\.(?:m3u8|mpd)(?:$|\?)/i.test(targetUrl.pathname);
  const edgeCacheable = method === 'GET' && !rangeHdr && !cookie && !looksPlaylist;
  const edgeCache = (edgeCacheable && typeof caches !== 'undefined') ? caches.default : null;
  const cacheKey = edgeCache ? new Request(reqUrl.toString(), { method: 'GET' }) : null;

  if (edgeCache && cacheKey) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const hitHdrs = new Headers(cached.headers);
        for (const [key, value] of Object.entries(cors())) hitHdrs.set(key, value);
        hitHdrs.set('X-Worker-Cache', 'HIT');
        return new Response(cached.body, { status: cached.status, headers: hitHdrs });
      }
    } catch { /* fall through to upstream fetch */ }
  }

  let refOrigin = targetUrl.origin;

  if (ref) {
    try {
      refOrigin = new URL(ref).origin;
    } catch {
      // Keep target origin.
    }
  }

  const upstream = await fetch(targetUrl.toString(), {
    headers: {
      'User-Agent':
        ua ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      ...(noref ? {} : { Referer: ref || targetUrl.origin + '/', Origin: refOrigin }),
      Accept: '*/*',
      ...(rangeHdr ? { Range: rangeHdr } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(edgeCacheable ? { cf: { cacheTtl: 3600, cacheEverything: true } } : {}),
  });

  const finalUrl = (() => {
    try { return new URL(upstream.url || targetUrl.toString()); }
    catch { return targetUrl; }
  })();

  const contentType =
    upstream.headers.get('content-type') || '';

  const path = finalUrl.pathname.toLowerCase();

  const isPlaylist =
    path.endsWith('.m3u8') ||
    contentType.includes('mpegurl') ||
    contentType.includes('vnd.apple.mpegurl');

  const isDash =
    path.endsWith('.mpd') ||
    contentType.includes('dash+xml');

  const proxyBase = reqUrl.origin + reqUrl.pathname;

  if (!upstream.ok) {
    const body = await upstream.text();

    return new Response(body, {
      status: upstream.status,
      headers: {
        ...cors(),
        'Content-Type': 'text/plain',
        'X-Proxy-Upstream': String(upstream.status),
      },
    });
  }

  if (isPlaylist) {
    const text = await upstream.text();

    const extras =
      (cookie
        ? '&cookie=' + encodeURIComponent(cookie)
        : '') +
      (ref ? '&ref=' + encodeURIComponent(ref) : '') +
      (ua ? '&ua=' + encodeURIComponent(ua) : '') +
      (noref ? '&noref=1' : '');

    const rewritten = rewritePlaylist(
      text,
      finalUrl,
      proxyBase,
      extras
    );

    return new Response(rewritten, {
      status: upstream.status,
      headers: {
        ...cors(),
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-cache',
      },
    });
  }

  if (isDash) {
    const xml = await upstream.text();
    const rewrittenMpd = xml.replace(/<BaseURL>([^<]+)<\/BaseURL>/g, (_m, rel) => {
      try { return `<BaseURL>${new URL(rel.trim(), finalUrl).toString()}</BaseURL>`; }
      catch { return `<BaseURL>${rel}</BaseURL>`; }
    });
    return new Response(rewrittenMpd, {
      status: upstream.status,
      headers: {
        ...cors(),
        'Content-Type': contentType || 'application/dash+xml',
        'Cache-Control': 'no-cache',
      },
    });
  }

  const headers = new Headers(upstream.headers);

  for (const [key, value] of Object.entries(cors())) {
    headers.set(key, value);
  }

  headers.delete('content-security-policy');

  const contentLen = Number(upstream.headers.get('content-length') || 0);
  const canStore = Boolean(edgeCache && cacheKey && upstream.status === 200 && upstream.body && (!contentLen || contentLen <= 25 * 1024 * 1024));
  if (canStore) {
    headers.set('Cache-Control', 'public, max-age=3600');
    headers.set('X-Worker-Cache', 'MISS');
    const [clientBody, cacheBody] = upstream.body.tee();
    ctx?.waitUntil?.(
      edgeCache.put(cacheKey, new Response(cacheBody, { status: upstream.status, headers: new Headers(headers) })).catch(() => {})
    );
    return new Response(clientBody, { status: upstream.status, headers });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}

function rewritePlaylist(
  text,
  baseUrl,
  proxyBase,
  extras = ''
) {
  const wrap = absUrl =>
    proxyBase +
    '?url=' +
    encodeURIComponent(absUrl) +
    extras;

  const parentQuery = baseUrl.search;

  const toAbs = ref => {
    const url = new URL(ref, baseUrl);

    if (!url.search && parentQuery) {
      url.search = parentQuery;
    }

    return url.toString();
  };

  return text
    .split('\n')
    .map(line => {
      const trimmed = line.trim();

      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        return line.replace(
          /URI="([^"]+)"/g,
          (_, uri) => `URI="${wrap(toAbs(uri))}"`
        );
      }

      return wrap(toAbs(trimmed));
    })
    .join('\n');
}

// SONYLIV FEED

async function handleSonyFeed() {
  try {
    let res = null;
    let text = '';
    for (const url of SONY_SOURCES) {
      try {
        const r = await fetchFresh(url, {
          accept: 'application/json',
          'user-agent': 'player.html/1.0',
        });
        const t = await r.text();
        res = r;
        text = t;
        if (r.ok && t && !t.trim().startsWith('<')) break;
      } catch {
        // Try next source.
      }
    }

    if (!res || !res.ok || text.trim().startsWith('<')) {
      return json(
        {
          error: 'sony_feed',
          detail: res ? `HTTP ${res.status}` : 'no_source',
        },
        502
      );
    }

    const parsed = JSON.parse(text);
    const matches = parsed.matches || [];

    const shape = m => ({
      id: String(m.contentId || ''),
      name: cleanName(
        m.match_name || m.event_name || 'Live'
      ),
      event: m.event_name || '',
      category: m.event_category || 'Sports',
      channel: m.broadcast_channel || '',
      lang: m.audioLanguageName || '',
      poster: m.src || '',
      logo: m.src || '',
      start: m.startTime || '',
      url: m.video_url || m.pub_url || m.dai_url || '',
    });

    const live = matches
      .filter(
        m =>
          m.isLive &&
          (m.video_url || m.pub_url || m.dai_url)
      )
      .map(shape);

    const upcoming = matches
      .filter(m => !m.isLive)
      .map(shape)
      .map(m => ({
        ...m,
        name: m.name.replace(
          /^upcoming\s*[-–]\s*/i,
          ''
        ),
        event: m.event.replace(
          /^upcoming\s*[-–]\s*/i,
          ''
        ),
        url: '',
      }));

    return json(
      { live, upcoming },
      200,
      {
        'X-Feed-Source': 'sonyliv.json',
        'X-Feed-Updated': String(
          parsed['last update time'] || ''
        ),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'sony_feed',
        detail: e.message,
      },
      502
    );
  }
}

// FANCODE FEED

async function handleFancodeFeed() {
  const errors = [];

  for (const url of FANCODE_SOURCES) {
    try {
      const res = await fetchFresh(url, {
        accept: 'application/json',
        'user-agent': 'player.html/1.0',
      });

      const text = await res.text();

      if (!res.ok || text.trim().startsWith('<')) {
        errors.push(`HTTP ${res.status}`);
        continue;
      }

      const parsed = JSON.parse(text);

      const matches =
        parsed.matches ||
        parsed.data ||
        (Array.isArray(parsed) ? parsed : []);

      const live = matches
        .filter(
          m =>
            String(m.status || '').toUpperCase() ===
            'LIVE'
        )
        .map(normalizeFancode)
        .filter(m => m && m.url);

      const upcoming = matches
        .filter(m => {
          const status = String(
            m.status || ''
          ).toUpperCase();

          return (
            status &&
            status !== 'LIVE' &&
            status !== 'COMPLETED' &&
            status !== 'ENDED'
          );
        })
        .map(normalizeFancode)
        .filter(Boolean)
        .map(m => ({
          ...m,
          url: '',
        }));

      if (!live.length && !upcoming.length) {
        errors.push('no fixtures');
        continue;
      }

      return json(
        { live, upcoming },
        200,
        {
          'X-Feed-Source': 'fancode',
          'X-Feed-Updated': String(
            parsed['last update time'] ||
            parsed.last_updated ||
            ''
          ),
        }
      );
    } catch (e) {
      errors.push(e.message);
    }
  }

  return json(
    {
      error: 'fancode_feed',
      tried: errors,
    },
    502
  );
}

function normalizeFancode(m) {
  let url = m.adfree_url || m.dai_url || '';

  if (!url && m.auto_streams && m.auto_streams[0]) {
    const auto = m.auto_streams[0].auto || {};

    const best = [
      '1080p5',
      '1080p',
      '720p',
      '540p',
      '480p',
      '360p',
      '240p',
    ].find(quality => auto[quality]);

    url = best
      ? auto[best]
      : typeof auto === 'string'
        ? auto
        : '';
  }

  const teams = [m.team_1, m.team_2]
    .filter(Boolean)
    .join(' vs ');

  const art =
    m.src ||
    m.image ||
    (m.image_cdn &&
      (m.image_cdn.LOGO || m.image_cdn.APP)) ||
    '';

  return {
    id: String(m.match_id || m.id || ''),
    name: cleanName(
      m.match_name ||
      teams ||
      m.title ||
      m.short_name ||
      'Live'
    ),
    event: m.event_name || m.title || '',
    category: m.event_category || m.category || 'Sports',
    lang: m.language || '',
    start: m.startTime || m.startDate || '',
    status: String(m.status || '').toUpperCase(),
    poster: art,
    logo: art,
    ua: m['user-agent'] || '',
    url,
  };
}

function cleanName(name) {
  return String(name || '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// PV SERVERS & URL PARSING

function pvServers(streamUrl, label) {
  const entries = Object.entries(streamUrl || {}).filter(
    ([, url]) => typeof url === 'string' && url
  );

  const rank = name => {
    const index = PV_SERVER_ORDER.indexOf(name);
    return index === -1 ? PV_SERVER_ORDER.length : index;
  };

  return entries
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([name, url]) => ({
      name: label ? `${label} · ${name}` : name,
      url,
    }));
}

// WILLOW SCHEDULE

function willowShape(m) {
  const bits = String(m.title || '').split(' - ');
  const name = bits.length > 1 ? bits[bits.length - 1].trim() : m.title || '';
  const event = bits.length > 1 ? bits.slice(0, -1).join(' · ').trim() : '';
  const [keyId = '', key = ''] = String(m.drm_key || '').split(':');

  const servers = [
    ...pvServers(m.stream_url_alpha, 'Alpha'),
    ...pvServers(m.stream_url_bravo, 'Bravo'),
  ];

  return {
    id: String(m.match_id || ''),
    name: name || 'Cricket', event, category: 'Cricket', lang: '',
    start: m.time || '', poster: m.cover_image || '', logo: m.cover_image || '',
    link: m.match_url || '',
    url: servers[0] ? servers[0].url : '',
    servers, keyId: keyId.trim(), key: key.trim(),
  };
}

async function handleWillowFeed() {
  try {
    const res = await fetchMirrored(
      'willow.json',
      WILLOW_JSON,
      {
        accept: 'application/json',
        'user-agent': 'player.html/1.0',
      }
    );

    const text = await res.text();

    if (!res.ok || text.trim().startsWith('<')) {
      return json(
        {
          error: 'willow_feed',
          detail: `HTTP ${res.status}`,
        },
        502
      );
    }

    const parsed = JSON.parse(text);
    const rows = parsed.Matches || [];

    const isLive = m => String(m.status || '').toUpperCase() === 'LIVE';

    const live = rows
      .filter(isLive)
      .map(willowShape)
      .filter(m => m.url);

    const upcoming = rows
      .filter(m => !isLive(m))
      .map(willowShape)
      .map(m => ({
        ...m,
        url: '',
        servers: []
      }));

    return json(
      { live, upcoming },
      200,
      {
        'X-Feed-Source': 'willow.json',
        'X-Feed-Updated': String((parsed.HeaderInfo || {}).LastUpdate || ''),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'willow_feed',
        detail: e.message,
      },
      502
    );
  }
}


// HOTSTAR FEED

async function handleHotstarFeed() {
  try {
    const res = await fetchMirrored(
      'hotstar.m3u',
      HOTSTAR_M3U,
      {
        accept: 'text/plain',
        'user-agent': 'player.html/1.0',
      }
    );

    const text = await res.text();

    if (!res.ok || !text.includes('#EXTM3U')) {
      return json(
        {
          error: 'hotstar_feed',
          detail: `HTTP ${res.status}`,
        },
        502
      );
    }

    const tok =
      /hdntl=exp=\d+[^~\s"&]*(?:~[^~\s"&]+)*/.exec(
        text
      );

    const token = tok ? tok[0] : '';
    const channels = [];
    const lines = text.split('\n');

    let cur = null;

    for (const raw of lines) {
      const line = raw.trim();

      if (!line) continue;

      if (line.startsWith('#EXTINF')) {
        const name = extinfName(line);

        const logo = (
          /tvg-logo="([^"]*)"/.exec(line) || [, '']
        )[1];

        const group = (
          /group-title="([^"]*)"/.exec(line) || [, '']
        )[1];

        cur = {
          name,
          logo,
          group: group || 'Other',
          keyId: '',
          key: '',
        };

        continue;
      }

      if (
        line.startsWith(
          '#KODIPROP:inputstream.adaptive.license_key='
        )
      ) {
        const pair =
          line.split('license_key=')[1] || '';

        const [kid, key] = pair.split(':');

        if (cur && kid && key) {
          cur.keyId = kid.trim();
          cur.key = key.trim();
        }

        continue;
      }

      if (line.startsWith('#')) continue;

      if (cur) {
        const url = line.split('?')[0];

        channels.push({
          id: slugId(cur.name),
          name: cur.name,
          group: cur.group,
          logo: cur.logo,
          url,
          keyId: cur.keyId,
          key: cur.key,
        });

        cur = null;
      }
    }

    if (!channels.length) {
      return json(
        {
          error: 'hotstar_feed',
          detail: 'parsed 0 channels',
        },
        502
      );
    }

    return json(
      { token, channels },
      200,
      {
        'X-Feed-Source': 'hotstar.m3u',
        'X-Channel-Count': String(channels.length),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'hotstar_feed',
        detail: e.message,
      },
      502
    );
  }
}

function slugId(name) {
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'channel'
  );
}

// PRIME SPORTS FEED

async function handlePrimeFeed() {
  try {
    const res = await fetchMirrored(
      'primesport.json',
      PRIME_JSON,
      {
        accept: 'application/json',
        'user-agent': 'player.html/1.0',
      }
    );

    const text = await res.text();

    if (!res.ok || text.trim().startsWith('<')) {
      return json(
        {
          error: 'prime_feed',
          detail: `HTTP ${res.status}`,
        },
        502
      );
    }

    const parsed = JSON.parse(text);
    const rows = parsed.Matches || [];

    const shape = m => {
      const title = String(m.title || '').trim();
      const cut = title.lastIndexOf(':');

      const name =
        cut > 0 ? title.slice(cut + 1).trim() : title;

      const event =
        cut > 0 ? title.slice(0, cut).trim() : '';

      const [keyId = '', key = ''] = String(
        m.drm_key || ''
      ).split(':');

      const servers = pvServers(m.stream_url);

      return {
        id: String(m.match_id || ''),
        name: name || 'Live',
        event,
        category: 'Sports',
        lang: '',
        start: m.time || '',
        poster: m.cover_image || '',
        logo: m.cover_image || '',
        link: m.match_url || '',
        url: servers[0] ? servers[0].url : '',
        servers,
        keyId: keyId.trim(),
        key: key.trim(),
      };
    };

    const isLive = m =>
      String(m.status || '').toUpperCase() === 'LIVE';

    const live = rows
      .filter(m => isLive(m))
      .map(shape)
      .filter(m => m.url);

    const upcoming = rows
      .filter(m => !isLive(m))
      .map(shape)
      .map(m => ({
        ...m,
        url: '',
        servers: [],
      }));

    return json(
      { live, upcoming },
      200,
      {
        'X-Feed-Source': 'primesport.json',
        'X-Feed-Updated': String(
          (parsed.HeaderInfo || {}).LastUpdate || ''
        ),
      }
    );
  } catch (e) {
    return json(
      {
        error: 'prime_feed',
        detail: e.message,
      },
      502
    );
  }
}