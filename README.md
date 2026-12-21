# きな食堂 ｜ PStack 検証実習

[![Kina CI](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml)

**通信が途切れて同じ注文を再送したら、厨房はカレーを何皿作るべきか。**

注文 A の応答が届かず、再送した方が先に成功したとします。お客さんが追加注文 B を送った直後、最初の A の応答が届きます。このとき「A の伝票は 1 枚だけ」「B は確認できるまで保留」を守れるか調べます。

## Actions で見るところ

[実行一覧](https://github.com/hironori-maruoka/kina-shokudo-pstack/actions/workflows/ci.yml)から実行を開き、各ジョブのログと Summary の Artifacts を見比べます。証跡の保存期間は 14 日です。

| ジョブ | 検証内容 | 主な証跡 |
| --- | --- | --- |
| [TLA+](formal/tla) | 注文の再送、保存の原子性、厨房での取り合い、応答消失を 4 モデルで検査。正常 4 設定と、指定の反例が出る 8 設定を確認 | `results.json` と各設定の TLC ログ |
| [Lean 4](formal/lean) | 34 件の定理と依存する公理を確認。Lean から出力した 1,000 通りのカートについて、5,000 件の注文判定と金額・件数を SQLite を使う参照実装と照合 | `axioms.log` と `vectors.csv` |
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

## 検証の範囲

[実験用アプリ](demo/sample.mjs)は 1 組の客と 2 回の注文を扱い、テスト中だけローカルで起動します。TLC の結果は設定した有限範囲、Lean の証明は定義した関数と前提に対するものです。SQLite との照合とブラウザ試験は具体例を使った検査で、実店舗向けシステム全体の正しさを保証するものではありません。
