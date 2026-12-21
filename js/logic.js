// 時刻・並べ替え・レイアウトの計算（画面に依存しない部分）
// 時刻は「0時からの分」で持つ。24:30 = 1470、29:00 = 1740。

export const TBD = 'TBD';   // 時間未定（出勤のみ）
export const LAST = 'LAST'; // Last（退勤のみ）

const START = 19 * 60;          // 19:00
const IN_END = 24 * 60 + 30;    // 24:30
const OUT_END = 29 * 60;        // 29:00（33:00にするならここを 33 * 60 に）
const STEP = 30;

export function timeLabel(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function range(from, to) {
  const out = [];
  for (let t = from; t <= to; t += STEP) out.push({ value: t, label: timeLabel(t) });
  return out;
}

export const IN_OPTIONS = [{ value: TBD, label: '時間未定' }, ...range(START, IN_END)];
export const OUT_OPTIONS = [{ value: LAST, label: 'Last' }, ...range(START, OUT_END)];

// select の value（文字列）を内部の値に戻す
export function parseIn(v) { return v === TBD ? TBD : Number(v); }
export function parseOut(v) {
  if (v === '' || v == null) return null;
  return v === LAST ? LAST : Number(v);
}

// 出勤する人の情報に問題があればメッセージを返す
export function validate(entry, name) {
  if (entry.in === TBD) return null;
  if (entry.out == null) return `${name}さんの退勤時間を選んでください（決まっていなければ「Last」）。`;
  if (entry.out !== LAST && entry.out <= entry.in) {
    return `${name}さんの退勤時間（${timeLabel(entry.out)}）が出勤時間（${timeLabel(entry.in)}）より前になっています。`;
  }
  return null;
}

// entries: [{castId, in, out}]、order: キャストIDの名簿順の配列
export function sortEntries(entries, order) {
  const idx = new Map(order.map((id, i) => [id, i]));
  const rank = (e) => idx.has(e.castId) ? idx.get(e.castId) : Infinity;
  return [...entries].sort((a, b) => {
    const at = a.in === TBD, bt = b.in === TBD;
    if (at !== bt) return at ? 1 : -1;      // 時間未定は後ろ
    if (!at && a.in !== b.in) return a.in - b.in; // 早い順
    return rank(a) - rank(b);               // 同じなら名簿順
  });
}

// 画像に書く時間の文字
export function timeText(entry) {
  if (entry.in === TBD) return '時間未定';
  const out = entry.out === LAST ? 'L' : timeLabel(entry.out);
  return `${timeLabel(entry.in)}~${out}`;
}

// 人数から各行の人数を決める（9人までは1行最大3人、上の行を少なく）
export function rowsFor(n) {
  if (n <= 0) return [];
  if (n <= 3) return [n];
  // 10人以上は1行4人まで（画像の高さに上限があるため、行を増やすと写真が横長になる）
  const perRow = n >= 10 ? 4 : 3;
  const rows = Math.ceil(n / perRow);
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => (i < rows - extra ? base : base + 1));
}

// ストーリーズ用（縦長 9:16）の行の分け方：6人までは1行2人、12人までは1行3人、それ以上は1行4人
export function storyRowsFor(n) {
  if (n <= 0) return [];
  if (n === 1) return [1];
  const perRow = n <= 6 ? 2 : n <= 12 ? 3 : 4;
  const rows = Math.ceil(n / perRow);
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => (i < rows - extra ? base : base + 1));
}

function placeCells(rows, width, rowH) {
  const cells = [];
  rows.forEach((count, r) => {
    for (let c = 0; c < count; c++) {
      const x = Math.round((width * c) / count);
      const x2 = Math.round((width * (c + 1)) / count);
      cells.push({ x, y: r * rowH, w: x2 - x, h: rowH });
    }
  });
  return cells;
}

// ストーリーズの枠画像（assets/story-frame.png）の大きさと、写真を入れる窓の位置（枠画像のピクセル）
export const STORY_FRAME = { src: 'assets/story-frame.png', w: 941, h: 1672, win: { x: 37, y: 404, w: 870, h: 863 } };

// 決まった四角（box）の中を、フィードと同じ行の分け方ですき間なく埋める
export function layoutInBox(n, box) {
  const rows = rowsFor(n);
  if (!rows.length) return [];
  const R = rows.length;
  const cells = [];
  rows.forEach((count, r) => {
    const y = Math.round(box.y + (box.h * r) / R);
    const y2 = Math.round(box.y + (box.h * (r + 1)) / R);
    for (let c = 0; c < count; c++) {
      const x = Math.round(box.x + (box.w * c) / count);
      const x2 = Math.round(box.x + (box.w * (c + 1)) / count);
      cells.push({ x, y, w: x2 - x, h: y2 - y });
    }
  });
  return cells;
}

// 各写真の枠（x, y, w, h）を返す。mode: 'feed'（フィード） | 'story'（ストーリーズ 1080×1920）
export function layout(n, width = 1080, mode = 'feed') {
  if (mode === 'story') {
    const rows = storyRowsFor(n);
    if (!rows.length) return { width, height: 0, cells: [] };
    const height = Math.round((width * 16) / 9);
    const rowH = Math.floor(height / rows.length);
    const cells = placeCells(rows, width, rowH);
    // 割り切れない端数は最後の行に足す
    const last = rows.length - 1;
    const rest = height - rowH * rows.length;
    cells.forEach((c) => { if (c.y === last * rowH) c.h += rest; });
    return { width, height, cells };
  }
  const rows = rowsFor(n);
  if (!rows.length) return { width, height: 0, cells: [] };
  // Instagram のフィードに載る縦横比（横:縦 = 4:5 〜 1.67:1）に収める
  const maxPerRow = Math.max(...rows);
  const R = rows.length;
  const preferred = (width / maxPerRow) * 1.5 * R;
  const maxH = Math.floor(width * 1.25);       // 4:5（縦長の限界）
  const minH = Math.ceil(width * 0.6);         // 1.67:1（横長の限界は1.91:1、余裕をとる）
  const total = Math.min(Math.max(preferred, minH), maxH);
  const rowH = total >= maxH ? Math.floor(maxH / R) : Math.ceil(total / R);
  return { width, height: rowH * rows.length, cells: placeCells(rows, width, rowH) };
}

// 日本時間の今日（yyyy-mm-dd）
export function todayJST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// 「12月12日（土）」
export function dateLabel(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = '日月火水木金土'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}月${d}日（${w}）`;
}
