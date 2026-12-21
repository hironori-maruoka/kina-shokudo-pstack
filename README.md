# きな食堂 ｜ PStack 検証実習

[![Kina CI](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml)

**通信が途切れて同じ注文を再送したら、厨房はカレーを何皿作るべきか。**

注文 A の応答が届かず、再送した方が先に成功したとします。お客さんが追加注文 B を送った直後、最初の A の応答が届きます。このとき「A の伝票は 1 枚だけ」「B は確認できるまで保留」を守れるか調べます。

## Actions で見るところ

[実行一覧](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml)から実行を開き、各ジョブのログと Summary の Artifacts を見比べます。証跡の保存期間は 14 日です。

| ジョブ | 検証内容 | 主な証跡 |
| --- | --- | --- |
| [TLA+](formal/tla) | 注文の再送、保存の原子性、厨房での取り合い、応答消失を 4 モデルで検査。正常 4 設定と、指定の反例が出る 8 設定を確認 | `results.json` と各設定の TLC ログ |
| [Lean 4](formal/lean) | 34 件の定理と依存する公理を確認。Lean から出力した 1,000 通りのカートについて、5,000 件の注文判定と金額・件数を SQLite 参照実装・実アプリの HTTP 応答と照合 | `axioms.log` と `vectors.csv` |
| [Playwright](tests/probe.mjs) | Chromium で応答の順序と切断を制御し、再読み込み後の保留復元と再送を確認。同じジョブで厨房の更新競合とロールバックの SQLite テストも実行 | `results.json` と再読み込み後の PNG |

[ワークフロー](.github/workflows/ci.yml)は main 宛ての PR、main への push、手動実行で起動します。`kina-ci-gate` は上記の 3 ジョブが全て成功したときだけ合格します。故障版では、狙った反例や不具合を検出できたときにテストが成功します。

## ローカルで再現する

Node.js 24.11.0、Java 17 または 21、Lean 4.34.1 を用意し、リポジトリのルートで実行します。`lean` と `java` は PATH に通してください。

```sh
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install --only-shell chromium
curl -fsSL -o tla2tools.jar https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar
npm test
```

Linux でブラウザの依存ライブラリも必要な場合は、インストール時に `--with-deps` を追加します。既存の JAR は環境変数 `TLA2TOOLS` で指定できます。個別実行は `npm run test:tla`、`npm run test:lean`、`npm run test:browser` です。出力は `evidence/` に保存されます。

故障版だけを体験するには `node tests/probe.mjs stale` を実行します。`KeepPending` が表示され、終了コード 1 になります。`node tests/probe.mjs fixed` では B が保留に残り、再送で元の伝票 2 番が返ります。

## 実演用アプリで追う注文

[app/](app/) は 03 番卓と厨房を再現します。ブラウザ試験のたびに、客席と厨房を別の環境で開き、空の SQLite を割り当てます。実店舗には接続しません。

1. カレーとコーヒーを注文し、受付番号 #001 を控えます。同じ要求が合計 3 回届いても、厨房の伝票は 1 枚です。
2. 同じ料理をもう一度注文します。新しい注文は #002 です。厨房で #001 の調理を始め、履歴に #002 受付済み、#001 調理中が並ぶことを確認します。
3. 注文 A の応答を遅らせ、再送の応答を先に返します。追加注文 B の送信後に A の古い応答を届け、B の応答を落とします。再読み込み後も B の確認を続けられ、同じ #002 を回収できるかを見ます。

`npm run test:restaurant` で実行できます。結果は `evidence/stages/`、`evidence/browser/restaurant/`、`evidence/browser/review/` に残ります。Codex から使う手順と画面別の判定は [verify](.agents/skills/verify/SKILL.md) を参照してください。

| 比較する版 | その版で実行するコマンド | 連打後の伝票 | 同じ要求を並列送信した後の伝票 |
| --- | --- | --- | --- |
| 初期版 `4ac22c9` | `node tests/stages.mjs before` | 3 枚 | 3 枚 |
| 画面修正 `5006327` | `node tests/stages.mjs intermediate` | 1 枚 | 3 枚 |
| 保存修正 `c5f7233` 以降 | `node tests/stages.mjs fixed` | 1 枚 | 1 枚 |

各版を別の作業フォルダで開いて依存関係をインストールしてください。実験間でデータは引き継ぎません。初期版や故障版はローカルの隔離された演習専用です。

## どこまで確かめられるか

- TLC は 2 注文、各 3 回までの送信など、各モデルに記した有限範囲を調べます。[Kitchen.tla](formal/tla/Kitchen.tla) の `KeepPending` と [Kina.lean](formal/lean/Kina.lean) の `staleSafe` が、古い応答から保留を守る条件に対応します。
- [HTTP 照合](tests/http-diff.mjs)では、Lean の期待値とアプリの実際の HTTP 応答・DB を行ごとに比較します。全 1,000 通りは固定メニュー 3 品を各 0〜9 点とした範囲です。
- [契約試験](tests/examiner.mjs)はアプリの計算関数を使わず、同額で違う料理、明細保存中の障害、同時の調理開始などを調べます。初回の評価後にこの回帰試験を公開しています。
- アプリとモデルの対応は人が確認します。モデルの証明だけで画面や通信の正しさまでは決まりません。決済や本番認証、複数店舗、サーバー再起動後の復旧は対象外です。
