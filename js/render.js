// 出勤告知画像を Canvas に描く
import { layout, layoutInBox, STORY_FRAME } from './logic.js';

const FONT = '"Hiragino Maru Gothic ProN","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';

// items: [{img: HTMLImageElement|ImageBitmap, focusY: 0..1, name, time}]
// mode: 'feed' | 'story'。ストーリーズは画面下の「メッセージを送信」欄に文字が隠れないよう、一番下の行の文字を上げる
export function drawSchedule(canvas, items, width = 1080, mode = 'feed') {
  const { height, cells } = layout(items.length, width, mode);
  const bottomSafe = mode === 'story' ? Math.round(height * 0.09) : 0;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  items.forEach((item, i) => {
    const cell = cells[i];
    drawPhoto(ctx, item.img, cell, item.focusY ?? 0.35);
    const lift = cell.y + cell.h >= height - 1 ? bottomSafe : 0;
    drawLabel(ctx, item.name, item.time, cell, lift);
  });
  return canvas;
}

// ストーリーズ：店の枠画像（1080×1920 に拡大）の窓の中に写真を並べる
export function drawStoryWithFrame(canvas, items, frameImg, width = 1080) {
  const scale = width / STORY_FRAME.w;
  const height = Math.round((width * 16) / 9);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fbe3ee';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(frameImg, 0, 0, width, STORY_FRAME.h * scale);
  const w = STORY_FRAME.win;
  // 窓のふちに枠画像の灰色が残らないよう、1px だけ外側まで覆う
  const box = { x: Math.floor(w.x * scale) - 1, y: Math.floor(w.y * scale) - 1, w: Math.ceil(w.w * scale) + 2, h: Math.ceil(w.h * scale) + 2 };
  const cells = layoutInBox(items.length, box);
  items.forEach((item, i) => {
    drawPhoto(ctx, item.img, cells[i], item.focusY ?? 0.35);
    drawLabel(ctx, item.name, item.time, cells[i]);
  });
  return canvas;
}

// 枠いっぱいに切り抜き（縦横比はそのまま）
function drawPhoto(ctx, img, cell, focusY) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(cell.w / iw, cell.h / ih);
  const sw = cell.w / scale;
  const sh = cell.h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) * Math.min(Math.max(focusY, 0), 1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.w, cell.h);
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, cell.x, cell.y, cell.w, cell.h);
  // 文字を読みやすくするため、下側だけうっすら明るくする
  const g = ctx.createLinearGradient(0, cell.y + cell.h * 0.7, 0, cell.y + cell.h);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(cell.x, cell.y + cell.h * 0.7, cell.w, cell.h * 0.3);
  ctx.restore();
}

function drawLabel(ctx, name, time, cell, lift = 0) {
  const maxW = cell.w * 0.9;
  const maxSize = Math.min(cell.w * 0.15, cell.h * 0.12, 84); // これより大きくしない（顔にかぶらないよう高さでも制限）
  const oneLineMin = cell.w * 0.115;            // 1行だとこれより小さくなるなら2行にする
  const minSize = 22;
  const oneLine = `${name} ${time}`;

  // 枠の幅に入る一番大きい文字サイズ
  const fit = (lines) => {
    const w = Math.max(...lines.map((l) => measure(ctx, l, 100))) / 100;
    return maxW / (w + 0.42); // 0.42 = 外側のふちの太さ（左右合計）
  };
  let lines = [oneLine];
  let size = Math.min(maxSize, fit(lines));
  if (size < oneLineMin) {
    lines = [name, time];
    size = Math.min(maxSize, fit(lines));
  }
  size = Math.max(minSize, Math.floor(size));
  ctx.font = `800 ${size}px ${FONT}`;

  const lineH = size * 1.15;
  const pad = Math.max(cell.h * 0.035, 12);
  const cx = cell.x + cell.w / 2;
  let y = cell.y + cell.h - pad - lift - lineH * (lines.length - 1);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  for (const line of lines) {
    // 外側のピンクのふち → 白いふち → ピンクの文字
    ctx.strokeStyle = 'rgba(255,120,190,0.55)';
    ctx.lineWidth = size * 0.42;
    ctx.strokeText(line, cx, y);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = size * 0.26;
    ctx.strokeText(line, cx, y);
    ctx.fillStyle = '#ff7ec4';
    ctx.fillText(line, cx, y);
    y += lineH;
  }
  ctx.restore();
}

function measure(ctx, text, size) {
  ctx.font = `800 ${size}px ${FONT}`;
  return ctx.measureText(text).width;
}
