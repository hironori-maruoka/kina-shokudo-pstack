# 注文の受付

## Sub-features

客席でカレーとコーヒーを各1点。確認してから確定する。

## How to get to it (user POV)

/order の curry-plus と coffee-plus、review、submit。

## Driving it with Playwright

`node tests/stages.mjs fixed` を実行する。390幅で中央タップとEnterを別々に試し、1280幅では3回押す。どれも注文1件、明細2行。

## Gotchas

強制クリックでは透明な覆いを見逃す。ボタン中央の命中要素も見る。
