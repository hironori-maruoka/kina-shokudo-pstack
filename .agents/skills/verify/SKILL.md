---
name: verify
description: Drive the きな食堂 checkout, history and kitchen on loopback with Playwright and inspect order identity, delayed replies and SQLite receipts. Use to verify an order change before a PR.
---

# きな食堂の検証

## Launch

リポジトリのルートで実行する。Node.js 24.11.0 とロックファイルの Chromium を使う。

```sh
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install --only-shell chromium
npm run test:browser
```

Linux で必要ならブラウザのインストールに `--with-deps` を付ける。起動と停止は各試験が担当する。短い撮り直しには `node tests/restaurant.mjs` を使う。事前に起動したサーバーは使わない。

## Doctor

`V/doctor` で 127.0.0.1 の自動ポート、メモリ内 SQLite、注文・明細 0 件、客席 390×844 を照合する。メニューの確認ボタンが見えるまで待つ。厨房には別ブラウザ環境で検査用の権限を渡す。違う接続先やデータを見たら中止する。

## Drive

[機能マップ](references/README.md)を使い、実際のタップ、通信、保存内容を合わせる。表示を直接書き換えない。フル検査は `npm test` で、Java・TLC・Lean の準備はリポジトリの README を参照する。

## Evidence

`evidence/browser/restaurant/` に操作前後の PNG と `results.json`、`evidence/stages/` に端末比較、`evidence/browser/contract*.json` に契約照合が残る。試験は必要な注文番号を記録し、Cookie・認証値は出さない。保存先を分けるときは `KINA_EVIDENCE` に毎回別の空フォルダを指定して個別実行する。録画が必要なときは `KINA_RECORD=1` で `node tests/restaurant.mjs` を実行する。成功時も失敗時も終了コードと対象コミット、結果、未検証の範囲を報告する。

## Cleanup

各試験の finally が自分のブラウザ、サーバー、DB を閉じる。既存データは初期化しない。終了後も証跡を開き、画面と集計が一致することを確認する。同じ出力先の同時実行を避ける。
