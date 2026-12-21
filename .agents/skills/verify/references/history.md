# 厨房と履歴

## Sub-features

同じ料理を追加し、厨房が最初の注文を調理中にする。

## How to get to it (user POV)

受付完了後の again、厨房の cook-1、受付完了後の history。

## Driving it with Playwright

`node tests/restaurant.mjs` を実行する。V1〜V5 で追加注文後は2件2,200円。厨房 #001 が調理中、履歴の先頭 #002 は受付済み。別の来店の履歴は空。

## Gotchas

厨房権限は検査時にだけ渡す。卓番は本人確認に使わない。
