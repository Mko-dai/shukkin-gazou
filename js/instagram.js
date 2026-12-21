// インスタ連携：設定の保存と、投稿サーバーへの送信
const KEY = 'shukkin-instagram-v1';
const DEFAULT_CAPTION = '{日付}の出勤メンバーです';

export function loadSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (_) { /* 作り直す */ }
  return { server: '', passcode: '', caption: DEFAULT_CAPTION, username: '', target: 'story', ...(s || {}) };
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* 保存できなくても続ける */ }
}

export function isConfigured(s) {
  return Boolean(s.server && s.passcode);
}

export function normalizeServer(url) {
  let u = (url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//.test(u)) u = `https://${u}`;
  return u.replace(/\/+$/, '');
}

export function fillCaption(template, dateLabel) {
  return (template || '').replaceAll('{日付}', dateLabel);
}

async function call(s, path, init = {}) {
  let res;
  try {
    res = await fetch(`${s.server}${path}`, {
      ...init,
      headers: { ...(init.headers || {}), 'X-Passcode': s.passcode },
    });
  } catch (_) {
    throw new Error('投稿サーバーにつながりません。電波と「サーバーのURL」を確かめてください。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `投稿サーバーでエラーが起きました（${res.status}）。`);
  return data;
}

// 接続確認：つながっている Instagram のユーザー名を返す
export async function checkConnection(s) {
  const data = await call(s, '/status');
  if (!data.connected) throw new Error(data.error || 'Instagram とまだつながっていません。');
  return data.username;
}

// 投稿：{ permalink, username } を返す
// type: 'story'（ストーリーズ） | 'feed'（フィード）
export async function postImage(s, blob, caption, type = 'story') {
  const q = new URLSearchParams({ caption, type });
  return call(s, `/post?${q}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
}
