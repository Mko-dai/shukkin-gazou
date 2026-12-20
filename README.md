# 出勤画像メーカー（shukkin-gazou）

ガールズバーの出勤メンバーと時間を選ぶだけで、SNS用の出勤告知画像（写真＋名前＋時間）を作るWebアプリ。
iPhone の Safari で使う。

**公開URL：https://mko-dai.github.io/shukkin-gazou/**仕様は [docs/spec.md](docs/spec.md)。

## 使い方
1. 「キャスト名簿」で名前と顔写真を登録（初回だけ）
2. 「今日の出勤」で出勤する人をタップし、出勤・退勤を選ぶ
3. 「画像を作成」→「iPhoneに保存」→「画像を保存」、または「インスタに投稿」（設定は [docs/instagram-setup.md](docs/instagram-setup.md)）

## 動かし方（パソコンで確認）
```
python3 -m http.server 8000
```
→ http://localhost:8000 を開く（ファイルを直接開くと動かない）

## テスト
```
node tests/logic.test.mjs
```

## ファイル
- `index.html` / `style.css` … 画面
- `js/logic.js` … 時刻の選択肢・並べ替え・レイアウト計算
- `js/render.js` … 画像を描く
- `js/db.js` … 名簿の保存（端末内 IndexedDB）
- `js/app.js` … 画面の動き
- `js/instagram.js` … インスタ連携（投稿サーバーとのやりとり）
- `worker/worker.js` … 投稿サーバー（Cloudflare Worker）
