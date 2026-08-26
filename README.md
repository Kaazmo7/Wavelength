# Wavelength

A two-player, peer-to-peer take on the Wavelength party game. One player is
the psychic, sees a hidden target on a spectrum between two concepts (e.g.
*Cold ↔ Hot*), and gives a one-word clue. The other player drags a dial to
guess where the clue points. Roles swap each round; you build a shared team
score together.

Play it live: `https://<your-username>.github.io/Wavelength/`

## How it works

This is a static site (plain HTML/CSS/JS, no build step, no backend) so it
runs entirely on GitHub Pages. Gameplay is **peer-to-peer**: the two
browsers connect directly to each other over WebRTC using
[Trystero](https://github.com/dmotz/trystero). Finding each other
(signaling) happens over a pool of redundant public relays, so no single
server has to stay up; once paired, game moves travel directly between the
two phones, not through any server of ours.

Both players simply join the same named room, so there is no host whose
connection has to stay registered — if a phone suspends the tab, it rejoins
when it wakes and the pairing completes.

1. Player A opens the site and taps **Create a game**, then shares the
   room code (**Share invite**, or the copy buttons) with Player B.
2. Player B opens the site, enters the code (or taps the shared link) and
   taps **Join a game**.
3. Once connected, the app alternates who is the psychic each round. Have
   fun!

Because there's no server storing game state, closing the tab or losing
the connection ends the game — just create a new room to play again.

## Troubleshooting connections

Open **[debug.html](debug.html)** on the device having trouble and tap *Run
tests*. It separates the failure modes that all look identical to a player:
whether WebRTC works at all on that network, whether a TURN relay is
reachable, and whether two peers can pair through the signaling relays.

**Both players just wait.** There is no "room not found" — an unused code is
simply an empty room — so both sides sit on the waiting screen until the
other arrives. If it never connects, the code was probably mistyped.

**If the default relays are blocked** on your network, add `?relay=mqtt` to
the URL on both devices to switch signaling to public MQTT brokers instead
of the default Nostr relays.

**Connections across mobile networks.** Most carriers use carrier-grade NAT,
which blocks direct peer-to-peer routes. The app is configured with public
STUN + TURN servers so it can relay when a direct connection isn't possible.
The free TURN servers are best-effort; if you play often and see failures,
swap `WL_ICE_SERVERS` in `js/iceconfig.js` for your own credentials from a
TURN provider (Metered, Twilio, or self-hosted coturn).

## Rebuilding the vendored bundle

`js/vendor/trystero.bundle.js` is committed so the site needs no build step.
To regenerate it after a dependency bump:

```bash
npm install @trystero-p2p/nostr @trystero-p2p/mqtt esbuild
echo "import{joinRoom as joinRoomNostr,selfId}from'@trystero-p2p/nostr';\
import{joinRoom as joinRoomMqtt}from'@trystero-p2p/mqtt';\
window.Trystero={joinRoomNostr,joinRoomMqtt,selfId};" > entry.js
npx esbuild entry.js --bundle --minify --format=iife --target=es2020 \
  --outfile=js/vendor/trystero.bundle.js
```

## Hosting on GitHub Pages

1. Push this repo to GitHub (already done if you're reading this there).
2. In the repo, go to **Settings → Pages** and set **Source** to
   **GitHub Actions**. (One-time setup step.)
3. The included workflow at `.github/workflows/deploy.yml` deploys the
   site automatically on every push to `main`. You can also trigger it
   manually from the **Actions** tab.
4. Your game will be live at `https://<your-username>.github.io/<repo>/`.

## Local development

No build step — just serve the folder statically, e.g.:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in two browser windows/tabs (or two
devices on the same network) to test a match.

## Project structure

```
index.html         Screens/markup for home, connecting, and game views
debug.html         Connection diagnostics page
css/style.css      Styling (mobile-first, dark theme)
js/wordpairs.js    Shared list of spectrum concept pairs
js/dial.js         The draggable semicircle dial widget (SVG)
js/iceconfig.js    STUN/TURN servers + app id, shared with debug.html
js/main.js         Connection handling (Trystero) + game state machine
js/vendor/         Bundled Trystero build (committed; no build step needed)
.github/workflows/deploy.yml   GitHub Pages deployment
```
