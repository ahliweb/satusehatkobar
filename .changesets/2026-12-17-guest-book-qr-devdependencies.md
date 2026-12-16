---
bump: patch
type: dependency
impact: internal
---

# Add qrcode-generator and jsqr as dev dependencies for the guest book prototype QR

The guest book prototype showed a placeholder box where the QR code goes. It now draws a real, scannable QR code that holds the point's guest address (`https://ssk.contoh.test/tamu/<token>`, a made-up address). `qrcode-generator` 2.0.4 (MIT) is bundled into `design/prototype/index.html` by `bun run ssk:prototype`, so the prototype stays one offline file. `jsqr` 1.4.0 (Apache-2.0) is used only by `tests/ssk-prototype-qr.test.mjs`, which reads the code back and checks it equals the input. Both are pinned exactly in the root `package.json`, `bun.lock` was updated by `bun install`, and there are no `overrides`. `bun audit` reports no vulnerabilities.
