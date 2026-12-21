# 通信断と再送

## Sub-features

送信結果が不明な注文を再読み込み後に同じ番号で確認する。

## How to get to it (user POV)

注文確認で「もう一度確認する」を選ぶ。

## Driving it with Playwright

`node tests/restaurant.mjs` を実行する。T4、F2、F3 の代理通信は保存後に応答だけを遮る。遅いAの後でBを保持し、再試行で #002、伝票2枚。

## Gotchas

3回すべての応答を失った場合は結果未確認を保つ。新しい注文は始めない。
