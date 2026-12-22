# Thiên Hà Mùi 2027 – Quần Đảo Rước Xuân

An interactive 3D Lunar New Year experience for the Year of the Goat (Đinh Mùi 2027).
All geometry, textures, audio and QR codes are generated procedurally: no image, model or audio files.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
```

## Build & deploy

```bash
npm run build      # typecheck + production bundle in dist/
npm run preview    # serve dist/ locally
```

`dist/` is fully static and uses relative paths (`base: './'`), so it works from any host or sub-path.

- **Cloudflare Pages:** build command `npm run build`, output directory `dist`.
- **Vercel:** framework preset "Vite" (or "Other"), build command `npm run build`, output directory `dist`.

## Modes

- **Rước Xuân** (default): lead Dê Ngọc across four golden cloud bridges, meet the 11 other zodiac animals in quick
  mini-games (Truyền Lửa with Ngọ, Gõ Nhịp Đàn Tranh, Đấu Sừng, Rượt Lộc) and gather all 12 at Cổng Tam Quan.
  Move with WASD / arrow keys, click or tap to walk (routes over the bridges), drag for a thumbstick, Space or
  "Gặp [Tên]" to meet. The La Bàn 12 Cung radar and the golden ground arrow always point to the next companion.
- **Húc Đèn**: the classic lantern headbutt below.
- **Ngắm 360°**: orbit and zoom around the whole archipelago.

## Controls (Húc Đèn)

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Start | Tap "Chạm để Khai Xuân" or anywhere | Enter / Space |
| Charge a jump | Hold anywhere on the scene | Hold Space |
| Aim | Move the pointer (a dotted arc previews the jump) | straight up |
| Launch | Release | Release Space |
| Steer in the air | Keep holding and move the pointer | – |
| Quick tap | Small hop + ripple on the lake | – |

Red lanterns give +100 Lộc and a wish; celestial (cyan) lanterns give one **Giọt Thiên Hà** and a rare wish.
Collect 8 for the finale. Tap the blossom tree for a lucky lì xì (+68…888 Lộc), the gate for golden butterflies.

- **Gieo Lộc** – pick who it is for (Ông bà, Bố mẹ, Người thương…), attach your score as a challenge and a
  calligraphy word, then send by native share (Zalo / Messenger), link, or a 1080×1350 PNG card with a QR code.
  The recipient opens a lì xì envelope, sees the sender's golden lantern rise, and their name forms in the finale sky.
- **Xin Chữ** – ông đồ Dê Ngọc writes Phúc, Lộc, Thọ, An… on red paper (downloadable PNG).
- **Giao Thừa** – the intro counts down to 00:00, 6 Feb 2027 (Vietnam time); at that moment the finale plays live.
  Demo: append `?giaothua=15`.
