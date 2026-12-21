# インスタ連携の設定手順

アプリの「インスタに投稿」ボタンを使えるようにするまでの手順。最初に1回だけ行う。

## 全体のしくみ
```
iPhone（出勤画像メーカー）
   │ 画像＋キャプション＋投稿パスコード
   ▼
投稿サーバー（Cloudflare Worker：worker/worker.js）
   │ 画像を1時間だけ公開URLに置く → Instagram API で投稿
   ▼
店の Instagram（プロアカウント）
```
- Instagram の合鍵（アクセストークン）はサーバーの中だけに置く。アプリにもGitHubにも入れない
- 投稿パスコードを知らない人はサーバーを使えない
- トークンは60日で切れるため、サーバーが毎日自動で更新する

## 設置状況
- 2026-12-21：Cloudflare の Worker `shukkin-insta`（https://shukkin-insta.mk0829.workers.dev）、KV `shukkin-insta-store`、POST_SECRET、Cron を設定済み
- 2026-12-21：Meta アプリ `shukkin-gazou`（ID 1936794911093413、ビジネスポートフォリオ「出勤画像メーカー」）を作成。@girls_bar_co（IG ID 17841443916243003）をテスター登録・承認
- 2026-12-21：新しい Meta アプリでは「Instagram ログイン」方式が使えず「統合ログイン」方式になった。開発者画面の「トークンを生成」はログインに戻るだけで使えなかったため、ログインURL → `/callback` で合鍵（システムユーザーのトークン、期限なし）をサーバーが直接受け取る形にした。APP_ID・IG_USER_ID（変数）、APP_SECRET（シークレット）を設定済み。接続確認 OK

### 合鍵を作り直すとき
店のアカウントで次のURLを開いて許可する（state はパスコードから作る値。パスコードを変えたら作り直す）：
`https://www.facebook.com/dialog/oauth?client_id=1936794911093413&config_id=4742229429331992&override_default_response_type=true&response_type=code&redirect_uri=https%3A%2F%2Fshukkin-insta.mk0829.workers.dev%2Fcallback&state=<sha256(POST_SECRET)の先頭16文字>`

## 1. Cloudflare（開発担当が行う）
1. Cloudflare のアカウントを作る（無料）
2. Workers & Pages → 作成 → Worker「shukkin-insta」を作り、`worker/worker.js` の中身を貼って保存・デプロイ
3. Workers KV で名前空間「shukkin-insta-store」を作る
4. Worker の設定 → バインディング → KV を追加：変数名 `STORE`、名前空間 shukkin-insta-store
5. 設定 → 変数とシークレット：
   - `POST_SECRET`（シークレット）… 投稿パスコード。長いランダムな文字列
   - `IG_TOKEN`（シークレット）… 手順2で作るトークン
6. 設定 → トリガー → Cron：`0 18 * * *`（毎日 日本時間3時にトークン更新）

## 2. Meta（Instagram）側
**開発担当が行う**
1. developers.facebook.com でアプリを作る（使い方：Instagram API の「Instagramログイン」）
2. アプリの役割 → 「Instagramテスター」に店の Instagram アカウントを追加する

**店長・オーナーが行う（数分）**
3. Instagram アプリ → 設定 →「ウェブサイトのアクセス許可」→「アプリとウェブサイト」→「テスターへの招待」で承認
4. 開発担当の画面の「アクセストークンを生成」で、店の Instagram にログインして許可する

**開発担当が行う**
5. 出てきたトークンを Cloudflare の `IG_TOKEN` に入れる

アプリは「開発モード」のままで使える（役割のあるアカウントにだけ投稿するため、Meta の審査は不要）。

## 3. iPhone のアプリ側
1. 「キャスト名簿」→「インスタ連携」に、サーバーのURL（`https://shukkin-insta.xxxx.workers.dev`）と投稿パスコードを入れる
2. 「保存して接続を確かめる」→「@店のアカウント とつながっています」と出ればOK

## うまくいかないとき
| 表示 | 原因と対処 |
|---|---|
| パスコードが違います | アプリのパスコードと `POST_SECRET` が違う |
| 投稿サーバーにつながりません | URLの打ち間違い、または電波 |
| 連携が切れています | トークン切れ。手順2の4〜5をやり直す |
| 投稿回数の上限 | 1日の上限（API経由で50〜100件）。時間をおく |
| 数分前に投稿済み | 同じ画像の2度押しを止めた（10分間） |

## 制限
- Instagram のフィードは縦横比 4:5〜1.91:1 しか受け付けない。画像はこの範囲に収まるように作っている
- 投稿は「フィード」だけ（ストーリーズは未対応）
