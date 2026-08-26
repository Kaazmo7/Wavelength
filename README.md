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
[PeerJS](https://peerjs.com/), which only uses its free public cloud
service to help two devices find each other (signaling) — once connected,
game moves travel directly between the two phones/computers, not through
any server of ours.

1. Player A opens the site and taps **Create a game**, then shares the
   room code (or the "copy link" button) with Player B by text/chat.
2. Player B opens the site, enters the code (or taps the shared link) and
   taps **Join a game**.
3. Once connected, the app alternates who is the psychic each round. Have
   fun!

Because there's no server storing game state, closing the tab or losing
the connection ends the game — just create a new room to play again.

## Troubleshooting connections

**"They never connect / it spins then fails."** The room code is only
registered while the host has the game open. Phones aggressively suspend
background tabs, so if the host creates a room and then switches to another
app to send the code, the room can disappear. The app now reconnects
automatically when you return to it, and the joining player retries for
about 45 seconds — but the most reliable flow is:

- Host taps **Share invite** (uses the native share sheet, which keeps the
  page alive) rather than switching apps manually, **or**
- Send the code from a different device, and leave the host's phone on the
  waiting screen.

**Connections across mobile networks.** Most carriers use carrier-grade NAT,
which blocks direct peer-to-peer routes. The app is configured with public
STUN + TURN servers so it can relay when a direct connection isn't possible.
The free TURN servers are best-effort; if you play often and see failures,
swap `PEER_OPTS.config.iceServers` in `js/main.js` for your own credentials
from a TURN provider (Metered, Twilio, or self-hosted coturn).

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
index.html        Screens/markup for home, connecting, and game views
css/style.css      Styling (mobile-first, dark theme)
js/wordpairs.js    Shared list of spectrum concept pairs
js/dial.js         The draggable semicircle dial widget (SVG)
js/main.js         Connection handling (PeerJS) + game state machine
.github/workflows/deploy.yml   GitHub Pages deployment
```
