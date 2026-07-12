# 🍎 Apple-Grams

A fast-paced multiplayer word game for 1–4 players — build your own crossword
grid faster than your friends. Peel, dump, and shout **APPLES!**

**No server required.** The whole game is a static web page: one player hosts
the game *in their browser tab*, and everyone else connects directly to them
peer-to-peer (WebRTC via [PeerJS](https://peerjs.com); the free public PeerJS
broker is used only to introduce the browsers to each other).

## Playing

1. Open the site, enter your name, and click **Host a new game**.
2. Copy the share link from the lobby and send it to your friends (up to 3 of
   them). They open the link, enter a name, and appear in your lobby.
3. Click **Start game** — everyone gets 21 tiles ("Split!").
4. Build your own connected crossword grid. Drag tiles from your rack onto the
   board (or tap a tile, then tap a square). Everyone's boards are visible
   live in the side panel — no secrets here.
5. Used every tile? Smash **PEEL!** — everyone draws one more tile.
6. Stuck with a `Q`? Drag it to the **Dump** bin: it goes back in the pouch
   and you draw three.
7. When the pouch has fewer tiles than there are players, the first person to
   use every tile calls **APPLES!** and wins.

**Honor system:** there's no dictionary — just like the tabletop game, you
police each other. When someone wins, inspect their board. If you find a
made-up word, the host can hit **🤢 Rotten apple**: the cheater is out, their
tiles go back in the pouch, and everyone else plays on.

### Good to know

- **The host's tab is the game.** If the host closes or reloads their tab the
  game pauses; the host can click **Resume game** on the home page and
  everyone reconnects automatically with their tiles intact.
- Guests who drop or reload can just reopen the invite link — their board
  comes right back.
- WebRTC peer-to-peer occasionally doesn't work on very restrictive networks
  (some corporate/school firewalls). Everyone being on a normal home network
  or phone hotspot is fine.

## Hosting the page (GitHub Pages)

The game is 100% static files, so GitHub Pages hosts it for free:

1. In this repository, go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to *Deploy from a branch*,
   pick the `main` branch and the `/ (root)` folder, and save.
3. After a minute the game is live at
   `https://<your-username>.github.io/apple-grams/` — that's the link you
   share (the invite links players send around are built from it
   automatically).

Any other static host (Netlify, Cloudflare Pages, `python -m http.server`)
works exactly the same way.

## Development

No build step, no dependencies to install:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

| File | What it is |
| --- | --- |
| `index.html` | All three screens (landing, lobby, game) |
| `css/style.css` | Styling |
| `js/app.js` | Game client + in-browser host/server logic |
| `js/peerjs.min.js` | Vendored PeerJS 1.5.4 (WebRTC plumbing) |

Rules constants (tile distribution, starting hand of 21, max 4 players) live
at the top of `js/app.js`.
