# Mùi Húc Bay

A one-minute New Year game for the Year of the Goat (Đinh Mùi 2027). **Every link is a level and a wish**: the sender
writes something to leave behind with the old year, the recipient has Mùi the porcelain goat headbutt it to pieces,
and the wish appears in the first morning light.

Hold to walk Mùi backwards, release when its hooves touch the golden line. Too short, just right, perfect or over the
edge: every hit breaks the calendar and opens the wish.

After the wish there is more to do:

- **Húc xin chữ**: ask for one of three words, then hit the red paper. How you hit is how it is written: flying, steady,
  shaky, or smeared with hoof prints. Save the word as a picture or send it with a wish.
- **Chúc đúng người**: suggestions for grandparents, parents, loved ones, friends, teachers and colleagues.
- **Đố bạn**: optionally challenge a friend to beat your run of perfect hits.

Everything is procedural (geometry, textures, sound). The only image file is the link preview.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + static bundle in dist/
npm run preview    # serve dist/
```

`dist/` is static and uses relative paths, so any host or sub-path works (Cloudflare Pages, Vercel, Netlify: build
command `npm run build`, output `dist`). Zalo, Messenger and Facebook need an absolute preview image URL, so build with
the final address:

```bash
SITE_URL=https://your.site npm run build
```

## Test

```bash
pip install playwright pillow && playwright install chromium
python scripts/qa.py http://localhost:5173/                       # needs `npm run dev`
QA_BUILD=http://localhost:4173/ python scripts/qa.py http://localhost:5173/ load   # needs `npm run preview`
```

Acceptance criteria: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). Regenerate the link preview with
`python scripts/make-og-image.py`.

## Links

`?m=<code>` carries sender, recipient, what to leave behind (24 characters), the wish (120) and, if chosen, a
calligraphy word and a challenge. Nothing is stored on a
server: anyone who has the link can read it. `?gift=` links from the previous version still open.

The previous version of this project, the zodiac archipelago, lives on the branch `quan-dao-ruoc-xuan`.
