// 出勤画像メーカー：Instagram 投稿サーバー（Cloudflare Worker）
//
// 必要な設定（Cloudflare の画面で行う）
//   KV の紐づけ   : 変数名 STORE
//   環境変数      : APP_ID … Meta アプリのID ／ シークレット APP_SECRET … Meta アプリの app secret（/callback で使う）
//   （任意）      : IG_USER_ID … 投稿先の Instagram アカウントID（Facebook 側のトークンのとき）
//   シークレット  : POST_SECRET … アプリに入れる投稿パスコード
//                   IG_TOKEN    … 最初の Instagram アクセストークン（以後は自動で更新して STORE に保存）
//   環境変数      : ALLOWED_ORIGIN … https://mko-dai.github.io （省略時もこれ）
//   Cron トリガー : 1日1回（例 "0 18 * * *"）… トークンの自動更新
//
// しくみ：アプリから JPEG を受け取る → STORE に1時間だけ置き、/img/xxx.jpg で公開
//        → Instagram がその URL から画像を取りに来る → 投稿

// トークンの種類で窓口が変わる
//   IGAA… … Instagram ログインのトークン → graph.instagram.com（60日で切れる → 毎日更新）
//   それ以外 … Facebook／統合ログインのトークン → graph.facebook.com（IG_USER_ID が必要なことがある）
const IG_GRAPH = 'https://graph.instagram.com';
const FB_GRAPH = 'https://graph.facebook.com/v25.0';
const graphFor = (token) => (token.startsWith('IG') ? IG_GRAPH : FB_GRAPH);
const IMG_TTL = 60 * 60;        // 画像を置いておく時間（秒）
const DUP_TTL = 10 * 60;        // 同じ画像の二重投稿を止める時間（秒）
const MAX_BYTES = 8 * 1024 * 1024;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = env.ALLOWED_ORIGIN || 'https://mko-dai.github.io';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Passcode',
      'Access-Control-Max-Age': '86400',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      // Instagram が画像を取りに来る場所（パスコード不要）
      const m = url.pathname.match(/^\/img\/([a-f0-9-]{36})\.jpg$/);
      if (m && request.method === 'GET') {
        const buf = await env.STORE.get(`img:${m[1]}`, 'arrayBuffer');
        if (!buf) return new Response('not found', { status: 404 });
        return new Response(buf, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
      }

      // Meta のログインから戻ってくる場所：code を合鍵に交換して保存する
      if (url.pathname === '/callback' && request.method === 'GET') {
        return html(await callback(env, url));
      }

      if (url.pathname === '/' && request.method === 'GET') {
        return new Response('shukkin-gazou instagram server: OK', { headers: cors });
      }

      // ここから下はパスコードが必要
      if (!(await checkPasscode(request, env))) {
        return json({ error: 'パスコードが違います。アプリの「インスタ連携」でパスコードを確かめてください。' }, 401, cors);
      }

      if (url.pathname === '/status' && request.method === 'GET') {
        const token = await getToken(env);
        if (!token) return json({ connected: false, error: 'Instagram のアクセストークンがまだ設定されていません。' }, 200, cors);
        const acct = await igAccount(env, token);
        return json({ connected: true, username: acct.username }, 200, cors);
      }

      if (url.pathname === '/post' && request.method === 'POST') {
        return json(await post(request, env, url), 200, cors);
      }

      return json({ error: 'not found' }, 404, cors);
    } catch (e) {
      return json({ error: e.message || String(e) }, e.status || 500, cors);
    }
  },

  // 1日1回：トークンを更新する（60日で切れるため）
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshToken(env));
  },
};

async function callback(env, url) {
  const err = url.searchParams.get('error_description') || url.searchParams.get('error');
  if (err) return `連携が取り消されました：${escapeHtml(err)}`;
  const code = url.searchParams.get('code');
  if (!code) return 'code がありません。';
  if (!env.POST_SECRET || url.searchParams.get('state') !== (await sha256(new TextEncoder().encode(env.POST_SECRET))).slice(0, 16)) {
    return 'state が一致しません。ログイン用のURLから開き直してください。';
  }
  if (!env.APP_ID || !env.APP_SECRET) return 'サーバーに APP_ID または APP_SECRET が設定されていません。';
  const u = new URL(`${FB_GRAPH}/oauth/access_token`);
  u.searchParams.set('client_id', env.APP_ID);
  u.searchParams.set('client_secret', env.APP_SECRET);
  u.searchParams.set('redirect_uri', `${url.origin}/callback`);
  u.searchParams.set('code', code);
  const res = await fetch(u);
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) return `合鍵の受け取りに失敗しました：${escapeHtml((data.error && data.error.message) || res.status)}`;
  await env.STORE.put('ig_token', data.access_token);
  await env.STORE.put('ig_token_refreshed_at', new Date().toISOString());
  try {
    const acct = await igAccount(env, data.access_token);
    return `連携できました：@${escapeHtml(acct.username)}。この画面は閉じてかまいません。`;
  } catch (e) {
    return `合鍵は保存しましたが、アカウントの確認でエラー：${escapeHtml(e.message)}`;
  }
}

async function post(request, env, url) {
  const story = url.searchParams.get('type') === 'story';
  const token = await getToken(env);
  if (!token) throw httpError(400, 'Instagram のアクセストークンがまだ設定されていません。');

  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('image/jpeg')) throw httpError(400, '画像は JPEG で送ってください。');
  const body = await request.arrayBuffer();
  if (!body.byteLength) throw httpError(400, '画像が空です。');
  if (body.byteLength > MAX_BYTES) throw httpError(400, '画像が大きすぎます（8MBまで）。');

  // 同じ画像を続けて投稿しないようにする（ボタンの2度押し対策）
  const hash = (story ? 'story:' : 'feed:') + (await sha256(body));
  if (await env.STORE.get(`dup:${hash}`)) {
    throw httpError(409, 'この画像は数分前に投稿済みです。二重投稿を防ぐため止めました。');
  }

  const caption = story ? '' : (url.searchParams.get('caption') || '').slice(0, 2200);
  const id = crypto.randomUUID();
  await env.STORE.put(`img:${id}`, body, { expirationTtl: IMG_TTL });
  const imageUrl = `${url.origin}/img/${id}.jpg`;

  const GRAPH = graphFor(token);
  const me = await igAccount(env, token);
  const igId = me.id;

  // 1. 投稿の下書き（コンテナ）を作る
  const container = await ig(`${GRAPH}/${igId}/media`, token,
    story ? { image_url: imageUrl, media_type: 'STORIES' } : { image_url: imageUrl, caption });

  // 2. Instagram 側の準備ができるまで待つ
  for (let i = 0; i < 15; i++) {
    const st = await ig(`${GRAPH}/${container.id}?fields=status_code,status`, token);
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') {
      throw httpError(502, `Instagram が画像を受け取れませんでした（${st.status || st.status_code}）。`);
    }
    if (i === 14) throw httpError(504, 'Instagram の準備が終わりませんでした。少し待ってから、Instagram に投稿されていないか確かめてください。');
    await sleep(2000);
  }

  // 3. 公開する
  const published = await ig(`${GRAPH}/${igId}/media_publish`, token, { creation_id: container.id });
  await env.STORE.put(`dup:${hash}`, '1', { expirationTtl: DUP_TTL });

  let permalink = null;
  try {
    permalink = (await ig(`${GRAPH}/${published.id}?fields=permalink`, token)).permalink || null;
  } catch (_) { /* リンクが取れなくても投稿はできている */ }

  return { ok: true, id: published.id, permalink, username: me.username, type: story ? 'story' : 'feed' };
}

// Instagram API を呼ぶ（params があれば POST）
async function ig(endpoint, token, params) {
  const u = new URL(endpoint);
  let res;
  if (params) {
    const form = new URLSearchParams({ ...params, access_token: token });
    res = await fetch(u, { method: 'POST', body: form });
  } else {
    u.searchParams.set('access_token', token);
    res = await fetch(u);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const err = data.error || {};
    const msg = err.code === 190
      ? 'Instagram との連携が切れています（アクセストークンの期限切れなど）。連携をやり直してください。'
      : err.code === 9 || err.code === 4 || err.code === 32
        ? 'Instagram の投稿回数の上限に達しました。時間をおいてください。'
        : `Instagram からエラーが返りました：${err.message || res.status}`;
    throw httpError(502, msg);
  }
  return data;
}

// 投稿先の Instagram アカウント { id, username }
async function igAccount(env, token) {
  const GRAPH = graphFor(token);
  if (env.IG_USER_ID) {
    const a = await ig(`${GRAPH}/${env.IG_USER_ID}?fields=username`, token);
    return { id: env.IG_USER_ID, username: a.username };
  }
  if (GRAPH === IG_GRAPH) {
    const me = await ig(`${GRAPH}/me?fields=user_id,username`, token);
    return { id: me.user_id || me.id, username: me.username };
  }
  // Facebook のトークン：つながっている Instagram ビジネスアカウントを探す
  const pages = await ig(`${GRAPH}/me/accounts?fields=instagram_business_account{id,username}`, token);
  const found = (pages.data || []).map((p) => p.instagram_business_account).find(Boolean);
  if (!found) throw httpError(400, '投稿先の Instagram アカウントが見つかりません。サーバーに IG_USER_ID を設定してください。');
  return { id: found.id, username: found.username };
}

async function getToken(env) {
  return (await env.STORE.get('ig_token')) || env.IG_TOKEN || null;
}

async function refreshToken(env) {
  const token = await getToken(env);
  if (!token || graphFor(token) !== IG_GRAPH) return; // Facebook 側のトークンは更新不要（または別の方法）
  const u = new URL(`${IG_GRAPH}/refresh_access_token`);
  u.searchParams.set('grant_type', 'ig_refresh_token');
  u.searchParams.set('access_token', token);
  const res = await fetch(u);
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.access_token) {
    await env.STORE.put('ig_token', data.access_token);
    await env.STORE.put('ig_token_refreshed_at', new Date().toISOString());
  }
}

async function checkPasscode(request, env) {
  const given = request.headers.get('X-Passcode') || '';
  const want = env.POST_SECRET || '';
  if (!want) return false;
  // 長さや中身で時間差が出にくい比べ方
  const [a, b] = await Promise.all([sha256(new TextEncoder().encode(given)), sha256(new TextEncoder().encode(want))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}
function html(msg) {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;padding:24px;font-size:18px">${msg}</body>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
