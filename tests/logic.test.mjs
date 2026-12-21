import assert from 'node:assert/strict';
import { storyRowsFor, IN_OPTIONS, OUT_OPTIONS, TBD, LAST, sortEntries, timeText, validate, rowsFor, layout, dateLabel, todayJST } from '../js/logic.js';

// 選択肢
assert.equal(IN_OPTIONS[0].label, '時間未定');
assert.equal(IN_OPTIONS.length, 13);
assert.equal(IN_OPTIONS.at(-1).label, '24:30');
assert.equal(OUT_OPTIONS[0].label, 'Last');
assert.equal(OUT_OPTIONS[1].label, '19:00');
assert.equal(OUT_OPTIONS.at(-1).label, '29:00');
assert.ok(OUT_OPTIONS.some((o) => o.label === '25:30'));

// 並べ替え：名簿順 a,b,c,d,e,f
const order = ['a', 'b', 'c', 'd', 'e', 'f'];
const e = [
  { castId: 'f', in: 19 * 60, out: LAST },
  { castId: 'a', in: TBD, out: null },
  { castId: 'e', in: 24 * 60, out: 27 * 60 },
  { castId: 'c', in: 19 * 60, out: 23 * 60 },
  { castId: 'd', in: TBD, out: null },
  { castId: 'b', in: 23 * 60 + 30, out: LAST },
];
assert.deepEqual(sortEntries(e, order).map((x) => x.castId), ['c', 'f', 'b', 'e', 'a', 'd']);

// 表示
assert.equal(timeText({ in: 19 * 60 + 30, out: LAST }), '19:30~L');
assert.equal(timeText({ in: 24 * 60, out: 29 * 60 }), '24:00~29:00');
assert.equal(timeText({ in: TBD, out: null }), '時間未定');

// 入力チェック
assert.equal(validate({ in: TBD, out: null }, 'x'), null);
assert.match(validate({ in: 20 * 60, out: null }, 'x'), /退勤時間を選んで/);
assert.match(validate({ in: 24 * 60, out: 23 * 60 }, 'x'), /前になっています/);
assert.equal(validate({ in: 24 * 60, out: 25 * 60 }, 'x'), null);
assert.equal(validate({ in: 24 * 60, out: LAST }, 'x'), null);

// レイアウト
assert.deepEqual([1,2,3,4,5,6,7,8,9,10].map(rowsFor), [[1],[2],[3],[2,2],[2,3],[3,3],[2,2,3],[2,3,3],[3,3,3],[3,3,4]]);
assert.deepEqual(rowsFor(12), [4,4,4]);
for (let n = 1; n <= 12; n++) {
  const L = layout(n);
  assert.equal(L.cells.length, n);
  const area = L.cells.reduce((s, c) => s + c.w * c.h, 0);
  assert.equal(area, L.width * L.height, `隙間なし n=${n}`);
  const ratio = L.width / L.height;
  assert.ok(ratio >= 0.8 && ratio <= 1.91, `インスタの縦横比 n=${n} ratio=${ratio}`);
}

// ストーリーズ
assert.deepEqual([1,2,3,4,5,6,7,9,10,12,13].map(storyRowsFor), [[1],[2],[1,2],[2,2],[1,2,2],[2,2,2],[2,2,3],[3,3,3],[2,2,3,3],[3,3,3,3],[3,3,3,4]]);
for (let n = 1; n <= 14; n++) {
  const L = layout(n, 1080, 'story');
  assert.equal(L.height, 1920);
  assert.equal(L.cells.reduce((s, c) => s + c.w * c.h, 0), 1080 * 1920, `ストーリーズ隙間なし n=${n}`);
}

// 日付
assert.equal(dateLabel('2026-10-22'), '10月22日（木）');
assert.equal(todayJST(new Date('2026-12-12T15:30:00Z')), '2026-12-13');
console.log('OK: すべてのテストに通りました');
