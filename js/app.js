import { STORY_FRAME, IN_OPTIONS, OUT_OPTIONS, TBD, parseIn, parseOut, validate, sortEntries, timeText, todayJST, dateLabel } from './logic.js';
import { drawSchedule, drawStoryWithFrame } from './render.js';
import * as db from './db.js';
import * as insta from './instagram.js';

const $ = (sel) => document.querySelector(sel);
const ATT_KEY = 'shukkin-attendance-v1';

let casts = [];
const photoUrls = new Map(); // castId -> objectURL
let att = loadAttendance();
let lastImage = null; // { blob, url, fileName }
let ig = insta.loadSettings();

// ---------- 共通 ----------
function showError(msg) {
  const box = $('#error');
  box.textContent = msg;
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function clearError() { $('#error').hidden = true; }

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2500);
}

function urlFor(cast) {
  if (!photoUrls.has(cast.id)) photoUrls.set(cast.id, URL.createObjectURL(cast.photo));
  return photoUrls.get(cast.id);
}
function dropUrl(id) {
  if (photoUrls.has(id)) { URL.revokeObjectURL(photoUrls.get(id)); photoUrls.delete(id); }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = src;
  });
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), type, quality);
  });
}

// 写真を長辺1200pxに縮めてJPEGにする
async function shrinkPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('画像ファイルを選んでください。');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const max = 1200;
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await canvasToBlob(c, 'image/jpeg', 0.9);
  } catch (e) {
    throw new Error('この写真は読み込めませんでした。別の写真を選ぶか、スクリーンショットにしてから選んでください。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
}

function storageError(e) {
  if (e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''))) {
    return '端末の保存容量が足りません。iPhoneの空き容量を増やすか、使っていないキャストを削除してください。';
  }
  return `保存できませんでした（${e && e.message ? e.message : e}）。ページを開き直してもう一度試してください。`;
}

// ---------- 出勤データ ----------
function loadAttendance() {
  const today = todayJST();
  let a = null;
  try { a = JSON.parse(localStorage.getItem(ATT_KEY)); } catch (_) { /* 壊れていたら作り直す */ }
  if (!a || typeof a !== 'object') a = { date: today, selected: [], times: {} };
  a.times = a.times || {};
  a.selected = a.selected || [];
  // 日付が変わったら出勤の選択だけ外す（時間は覚えておく）
  if (a.savedOn !== today) { a.selected = []; a.date = today; a.savedOn = today; }
  return a;
}
function saveAttendance() {
  att.savedOn = todayJST();
  try { localStorage.setItem(ATT_KEY, JSON.stringify(att)); } catch (_) { /* 保存できなくても続ける */ }
}
function timesOf(id) {
  if (!att.times[id]) att.times[id] = { in: TBD, out: null };
  return att.times[id];
}

// ---------- タブ ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `panel-${name}`; });
  $('#make-bar').hidden = name !== 'today';
  clearError();
  window.scrollTo(0, 0);
}

// ---------- 今日の出勤 ----------
function optionHtml(opts, selected, minExclusive) {
  return opts.map((o) => {
    const disabled = minExclusive != null && typeof o.value === 'number' && o.value <= minExclusive;
    const sel = String(o.value) === String(selected) ? ' selected' : '';
    return `<option value="${o.value}"${sel}${disabled ? ' disabled' : ''}>${o.label}</option>`;
  }).join('');
}

function renderToday() {
  const list = $('#today-list');
  $('#date-label').textContent = dateLabel(att.date);
  $('#date').value = att.date;
  if (!casts.length) {
    list.innerHTML = '<p class="empty">まだキャストがいません。<br>下の「キャスト名簿」から登録してください。</p>';
    updateCount();
    return;
  }
  list.innerHTML = '';
  for (const cast of casts) {
    const on = att.selected.includes(cast.id);
    const t = timesOf(cast.id);
    const row = document.createElement('div');
    row.className = 'cast-row' + (on ? ' on' : '');
    row.innerHTML = `
      <button type="button" class="pick" aria-pressed="${on}">
        <img src="${urlFor(cast)}" alt="">
        <span class="name"></span>
        <span class="state">${on ? '出勤' : '休み'}</span>
      </button>
      ${on ? `
      <div class="times">
        <label>出勤<select class="in">${optionHtml(IN_OPTIONS, t.in)}</select></label>
        <span class="tilde">〜</span>
        <label>退勤<select class="out" ${t.in === TBD ? 'disabled' : ''}>
          ${t.in === TBD ? '<option>時間未定</option>' : `<option value="" ${t.out == null ? 'selected' : ''} disabled>選択</option>${optionHtml(OUT_OPTIONS, t.out, t.in)}`}
        </select></label>
      </div>` : ''}`;
    row.querySelector('.name').textContent = cast.name;
    row.querySelector('.pick').addEventListener('click', () => {
      att.selected = on ? att.selected.filter((id) => id !== cast.id) : [...att.selected, cast.id];
      saveAttendance();
      renderToday();
    });
    if (on) {
      row.querySelector('.in').addEventListener('change', (e) => {
        t.in = parseIn(e.target.value);
        if (t.in === TBD) t.out = null;
        else if (typeof t.out === 'number' && t.out <= t.in) t.out = null;
        saveAttendance();
        renderToday();
      });
      const outSel = row.querySelector('.out');
      if (t.in !== TBD) {
        outSel.addEventListener('change', (e) => { t.out = parseOut(e.target.value); saveAttendance(); clearError(); });
      }
    }
    list.appendChild(row);
  }
  updateCount();
}

function updateCount() {
  const n = att.selected.filter((id) => casts.some((c) => c.id === id)).length;
  $('#count').textContent = `${n}人`;
}

async function makeImage() {
  clearError();
  const btn = $('#make');
  const selectedCasts = casts.filter((c) => att.selected.includes(c.id));
  if (!selectedCasts.length) return showError('出勤するキャストが選ばれていません。名前をタップして「出勤」にしてください。');

  const entries = selectedCasts.map((c) => ({ castId: c.id, ...timesOf(c.id) }));
  for (const e of entries) {
    const msg = validate(e, casts.find((c) => c.id === e.castId).name);
    if (msg) return showError(msg);
  }
  const sorted = sortEntries(entries, casts.map((c) => c.id));

  btn.disabled = true;
  btn.textContent = '作成中…';
  try {
    const items = [];
    for (const e of sorted) {
      const cast = casts.find((c) => c.id === e.castId);
      let img;
      try { img = await loadImage(urlFor(cast)); } catch (_) {
        throw new Error(`${cast.name}さんの写真を読み込めませんでした。「キャスト名簿」で写真を登録し直してください。`);
      }
      items.push({ img, focusY: cast.focusY ?? 0.35, name: cast.name, time: timeText(e) });
    }
    // フィード用とストーリーズ用を両方作る（ストーリーズは店の枠画像の中に並べる）
    let frame = null;
    try { frame = await loadImage(STORY_FRAME.src); } catch (_) { /* 枠が読めなければ枠なしで作る */ }
    const made = {};
    for (const mode of ['story', 'feed']) {
      const canvas = document.createElement('canvas');
      if (mode === 'story' && frame) drawStoryWithFrame(canvas, items, frame);
      else drawSchedule(canvas, items, 1080, mode);
      const blob = await canvasToBlob(canvas);
      made[mode] = { blob, url: URL.createObjectURL(blob) };
    }
    if (lastImage) { URL.revokeObjectURL(lastImage.story.url); URL.revokeObjectURL(lastImage.feed.url); }
    const [, m, d] = att.date.split('-');
    lastImage = { ...made, fileName: `出勤_${Number(m)}月${Number(d)}日` };
    showTarget();
    $('#preview-date').textContent = `${dateLabel(att.date)}・${items.length}人`;
    renderIgBox();
    $('#preview').hidden = false;
  } catch (e) {
    showError(e.message || '画像を作れませんでした。ページを開き直してもう一度試してください。');
  } finally {
    btn.disabled = false;
    btn.textContent = '画像を作成';
  }
}

function currentImage() {
  return lastImage[ig.target === 'feed' ? 'feed' : 'story'];
}

// 「ストーリーズ／フィード」の切り替えに合わせてプレビューを変える
function showTarget() {
  const story = ig.target !== 'feed';
  document.querySelectorAll('.target-btn').forEach((b) => b.classList.toggle('active', (b.dataset.target === 'story') === story));
  if (lastImage) $('#preview-img').src = currentImage().url;
  $('#ig-caption-field').hidden = story; // ストーリーズにはキャプションがない
  if (!$('#ig-box').hidden) {
    $('#ig-post').textContent = `${story ? 'ストーリーズ' : 'フィード'}に投稿${ig.username ? `（@${ig.username}）` : ''}`;
  }
}

async function saveImage() {
  if (!lastImage) return;
  // 保存は、切り替えに関係なくいつも「顔写真のみ」の画像（ポケパラなどに載せるため。枠や案内文は入れない）
  const img = lastImage.feed;
  const file = new File([img.blob], `${lastImage.fileName}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 自分で閉じた
      // それ以外は下の方法へ
    }
  }
  // 共有メニューが使えないとき：ダウンロード＋長押しの案内
  const a = document.createElement('a');
  a.href = img.url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  $('#save-hint').hidden = false;
}

// ---------- キャスト名簿 ----------
function renderRoster() {
  const list = $('#roster-list');
  $('#roster-count').textContent = `${casts.length}人`;
  if (!casts.length) { list.innerHTML = '<p class="empty">まだ登録されていません。</p>'; return; }
  list.innerHTML = '';
  casts.forEach((cast, i) => {
    const row = document.createElement('div');
    row.className = 'roster-row';
    row.innerHTML = `
      <span class="num">${i + 1}</span>
      <img src="${urlFor(cast)}" alt="">
      <span class="name"></span>
      <div class="ops">
        <button type="button" class="icon up" ${i === 0 ? 'disabled' : ''} aria-label="上へ">↑</button>
        <button type="button" class="icon down" ${i === casts.length - 1 ? 'disabled' : ''} aria-label="下へ">↓</button>
        <button type="button" class="small edit">編集</button>
      </div>`;
    row.querySelector('.name').textContent = cast.name;
    row.querySelector('.up').addEventListener('click', () => move(i, -1));
    row.querySelector('.down').addEventListener('click', () => move(i, 1));
    row.querySelector('.edit').addEventListener('click', () => openEdit(cast));
    list.appendChild(row);
  });
}

async function move(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= casts.length) return;
  [casts[i], casts[j]] = [casts[j], casts[i]];
  casts.forEach((c, k) => { c.order = k; });
  try { await db.putCasts(casts); } catch (e) { showError(storageError(e)); }
  renderRoster();
  renderToday();
}

async function addCast(ev) {
  ev.preventDefault();
  clearError();
  const name = $('#new-name').value.trim();
  const file = $('#new-photo').files[0];
  if (!name) return showError('キャスト名を入力してください。');
  if (!file) return showError('顔写真を選んでください。');
  const btn = $('#add-btn');
  btn.disabled = true;
  try {
    const photo = await shrinkPhoto(file);
    const cast = { id: newId(), name, photo, focusY: 0.35, order: casts.length };
    await db.putCast(cast);
    casts.push(cast);
    $('#add-form').reset();
    $('#new-photo-name').textContent = '写真を選ぶ';
    renderRoster();
    renderToday();
    toast(`${name}さんを登録しました`);
    db.requestPersist();
  } catch (e) {
    showError(e instanceof DOMException ? storageError(e) : e.message);
  } finally {
    btn.disabled = false;
  }
}

// 編集
let editing = null; // { cast, photo, focusY }
function openEdit(cast) {
  editing = { cast, photo: cast.photo, focusY: cast.focusY ?? 0.35, url: urlFor(cast) };
  $('#edit-name').value = cast.name;
  $('#edit-error').hidden = true;
  $('#edit-focus').value = Math.round(editing.focusY * 100);
  $('#edit').hidden = false;
  drawEditPreview();
}
async function drawEditPreview() {
  if (!editing) return;
  const img = await loadImage(editing.url).catch(() => null);
  if (!img) return;
  const c = $('#edit-preview');
  drawSchedule(c, [{ img, focusY: editing.focusY, name: $('#edit-name').value || '名前', time: '20:00~L' }], 360);
}
function closeEdit() {
  if (editing && editing.url !== urlFor(editing.cast)) URL.revokeObjectURL(editing.url);
  editing = null;
  $('#edit').hidden = true;
}
async function saveEdit() {
  const name = $('#edit-name').value.trim();
  if (!name) { alertIn('#edit-error', 'キャスト名を入力してください。'); return; }
  const c = editing.cast;
  const photoChanged = editing.photo !== c.photo;
  const updated = { ...c, name, photo: editing.photo, focusY: editing.focusY };
  try {
    await db.putCast(updated);
  } catch (e) { alertIn('#edit-error', storageError(e)); return; }
  if (photoChanged) { URL.revokeObjectURL(editing.url); dropUrl(c.id); }
  Object.assign(c, updated);
  editing = null;
  $('#edit').hidden = true;
  renderRoster();
  renderToday();
  toast('保存しました');
}
async function removeCast() {
  const c = editing.cast;
  if (!confirm(`${c.name}さんを名簿から削除しますか？\n（写真も消えます。元に戻せません）`)) return;
  try { await db.deleteCast(c.id); } catch (e) { alertIn('#edit-error', storageError(e)); return; }
  dropUrl(c.id);
  casts = casts.filter((x) => x.id !== c.id);
  casts.forEach((x, k) => { x.order = k; });
  await db.putCasts(casts).catch(() => {});
  att.selected = att.selected.filter((id) => id !== c.id);
  delete att.times[c.id];
  saveAttendance();
  closeEdit();
  renderRoster();
  renderToday();
  toast('削除しました');
}
function alertIn(sel, msg) { const el = $(sel); el.textContent = msg; el.hidden = false; }

// ---------- インスタ連携 ----------
function setIgStatus(msg, ok) {
  const el = $('#ig-status');
  el.textContent = msg;
  el.className = 'hint ' + (ok === true ? 'ig-ok' : ok === false ? 'ig-ng' : '');
}

function renderIgSettings() {
  $('#ig-server').value = ig.server;
  $('#ig-pass').value = ig.passcode;
  if (!insta.isConfigured(ig)) setIgStatus('未設定です。');
  else if (ig.username) setIgStatus(`@${ig.username} とつながっています。`, true);
  else setIgStatus('');
}

async function checkIg() {
  ig.server = insta.normalizeServer($('#ig-server').value);
  ig.passcode = $('#ig-pass').value.trim();
  ig.username = '';
  insta.saveSettings(ig);
  $('#ig-server').value = ig.server;
  if (!insta.isConfigured(ig)) { setIgStatus('サーバーのURLとパスコードを両方入れてください。', false); return; }
  const btn = $('#ig-check');
  btn.disabled = true;
  setIgStatus('確認中…');
  try {
    ig.username = await insta.checkConnection(ig);
    insta.saveSettings(ig);
    setIgStatus(`@${ig.username} とつながっています。`, true);
  } catch (e) {
    setIgStatus(e.message, false);
  } finally {
    btn.disabled = false;
  }
}

function renderIgBox() {
  const box = $('#ig-box');
  box.hidden = !insta.isConfigured(ig);
  if (box.hidden) return;
  $('#ig-caption').value = insta.fillCaption(ig.caption, dateLabel(att.date));
  $('#ig-post').disabled = false;
  $('#ig-result').hidden = true;
  showTarget();
}

async function postToInstagram() {
  if (!lastImage) return;
  const story = ig.target !== 'feed';
  const caption = story ? '' : $('#ig-caption').value;
  const who = ig.username ? `@${ig.username}` : '店のアカウント';
  if (!confirm(`${who} の${story ? 'ストーリーズ' : 'フィード'}にこの画像を投稿します。\n投稿すると、すぐにお客さんに見えます。よろしいですか？`)) return;
  if (!story) {
    // 次回のために、日付の部分を {日付} に戻して文章を覚えておく
    ig.caption = caption.replaceAll(dateLabel(att.date), '{日付}');
    insta.saveSettings(ig);
  }

  const btn = $('#ig-post');
  const out = $('#ig-result');
  btn.disabled = true;
  btn.textContent = '投稿中…（30秒ほどかかります）';
  out.hidden = true;
  try {
    const r = await insta.postImage(ig, currentImage().blob, caption, story ? 'story' : 'feed');
    if (r.username) { ig.username = r.username; insta.saveSettings(ig); }
    out.className = 'hint ig-ok';
    out.innerHTML = '';
    out.append(`✓ インスタの${story ? 'ストーリーズ' : 'フィード'}に投稿しました。`);
    if (r.permalink) {
      const a = document.createElement('a');
      a.href = r.permalink; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '投稿を見る';
      out.append(' ', a);
    }
    btn.textContent = '投稿済み';
  } catch (e) {
    out.className = 'hint ig-ng';
    out.textContent = e.message;
    btn.disabled = false;
    btn.textContent = 'もう一度投稿する';
  }
  out.hidden = false;
}

// ---------- バックアップ ----------
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
async function exportBackup() {
  clearError();
  if (!casts.length) return showError('書き出すキャストがいません。');
  const data = { app: 'shukkin-gazou', version: 1, exportedAt: new Date().toISOString(), casts: [] };
  for (const c of casts) data.casts.push({ name: c.name, focusY: c.focusY, order: c.order, photo: await blobToDataUrl(c.photo) });
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const fileName = `キャスト名簿_${todayJST()}.json`;
  const file = new File([blob], fileName, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('書き出しました（「ファイル」アプリに保存されます）');
}
async function importBackup(ev) {
  clearError();
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch (_) { return showError('このファイルは読み込めません。書き出したバックアップファイル（.json）を選んでください。'); }
  if (!data || data.app !== 'shukkin-gazou' || !Array.isArray(data.casts)) return showError('このアプリのバックアップファイルではありません。');
  if (!confirm(`バックアップの${data.casts.length}人で、今の名簿（${casts.length}人）を置き換えますか？`)) return;
  try {
    const next = [];
    for (const [k, c] of data.casts.entries()) {
      const photo = await (await fetch(c.photo)).blob();
      next.push({ id: newId(), name: String(c.name), photo, focusY: typeof c.focusY === 'number' ? c.focusY : 0.35, order: k });
    }
    await db.clearCasts();
    await db.putCasts(next);
    casts.forEach((c) => dropUrl(c.id));
    casts = next;
    att = { date: todayJST(), savedOn: todayJST(), selected: [], times: {} };
    saveAttendance();
    renderRoster();
    renderToday();
    toast(`${next.length}人を読み込みました`);
  } catch (e) {
    showError(storageError(e));
  }
}

// ---------- 起動 ----------
async function init() {
  $('#date').addEventListener('change', (e) => {
    att.date = e.target.value || todayJST();
    saveAttendance();
    $('#date-label').textContent = dateLabel(att.date);
  });
  $('#today-btn').addEventListener('click', () => { att.date = todayJST(); saveAttendance(); renderToday(); });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#make').addEventListener('click', makeImage);
  $('#save').addEventListener('click', saveImage);
  $('#preview-close').addEventListener('click', () => { $('#preview').hidden = true; $('#save-hint').hidden = true; });
  $('#add-form').addEventListener('submit', addCast);
  $('#new-photo').addEventListener('change', (e) => {
    $('#new-photo-name').textContent = e.target.files[0] ? '写真を選びました ✓' : '写真を選ぶ';
  });
  $('#edit-cancel').addEventListener('click', closeEdit);
  $('#edit-save').addEventListener('click', saveEdit);
  $('#edit-delete').addEventListener('click', removeCast);
  $('#edit-name').addEventListener('input', drawEditPreview);
  $('#edit-focus').addEventListener('input', (e) => { editing.focusY = Number(e.target.value) / 100; drawEditPreview(); });
  $('#edit-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !editing) return;
    try {
      const photo = await shrinkPhoto(file);
      if (editing.url !== urlFor(editing.cast)) URL.revokeObjectURL(editing.url);
      editing.photo = photo;
      editing.url = URL.createObjectURL(photo);
      drawEditPreview();
    } catch (err) { alertIn('#edit-error', err.message); }
  });
  $('#ig-check').addEventListener('click', checkIg);
  $('#ig-post').addEventListener('click', postToInstagram);
  document.querySelectorAll('.target-btn').forEach((b) => b.addEventListener('click', () => {
    ig.target = b.dataset.target;
    insta.saveSettings(ig);
    $('#ig-result').hidden = true;
    $('#ig-post').disabled = false;
    showTarget();
  }));
  renderIgSettings();
  $('#export').addEventListener('click', exportBackup);
  $('#import').addEventListener('change', importBackup);

  try {
    casts = await db.getCasts();
  } catch (e) {
    showError('名簿を読み込めませんでした。プライベートブラウズでは使えません。通常のタブで開いてください。');
  }
  renderToday();
  renderRoster();
  if (!casts.length) showTab('roster');
}

init();
