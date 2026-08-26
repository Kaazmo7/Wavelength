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
