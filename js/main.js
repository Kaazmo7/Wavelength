(() => {
  "use strict";

  // Ambiguous glyphs (0/O, 1/I) are out, and so are W and L: codes are shown
  // to players as "WL-XXXXX", so keeping W/L out of the alphabet means a
  // leading "WL" is always the display prefix and never part of the code.
  const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVXYZ";

  // Connection settings live in js/iceconfig.js, shared with debug.html.
  const PEER_PREFIX = WL_PEER_PREFIX;
  const PEER_OPTS = WL_PEER_OPTS;

  const $ = (id) => document.getElementById(id);

  const screens = {
    home: $("screen-home"),
    hostWait: $("screen-host-wait"),
    joinWait: $("screen-join-wait"),
    game: $("screen-game"),
  };

  function showScreen(name) {
    Object.values(screens).forEach((s) => s.classList.remove("active"));
    screens[name].classList.add("active");
  }

  function randomCode(len = 5) {
    let s = "";
    for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }

  function normalizeCode(raw) {
    // Accepts "WL-4F9K", "wl4f9k", " 4F9K ", or a pasted share link.
    const fromLink = /[?&]room=([^&\s]+)/i.exec(raw);
    const text = fromLink ? fromLink[1] : raw;
    return text.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^WL/, "");
  }

  function escapeHtml(s) {
    const div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
  }

  // ---------------------------------------------------------------------
  // Connection state
  // ---------------------------------------------------------------------
  let peer = null;
  let conn = null;
  let isHost = false;
  let myName = "";
  let peerName = "Your partner";
  let roomCode = "";
  let round1Started = false;

  // ---------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------
  const game = {
    round: 1,
    teamScore: 0,
    psychicIsMe: false,
    pairIndex: -1,
    target: null,  // known only while I'm psychic, or after reveal
    clue: "",
    guess: 50,
    phase: "idle", // idle | psychic-clue | psychic-wait | guesser-wait-clue | guesser-guessing | guesser-wait-reveal | reveal
  };

  function resetGameState() {
    game.round = 1;
    game.teamScore = 0;
    game.psychicIsMe = false;
    game.pairIndex = -1;
    game.target = null;
    game.clue = "";
    game.guess = 50;
    game.phase = "idle";
    round1Started = false;
  }

  function send(msg) {
    if (conn && conn.open) conn.send(msg);
  }

  function cleanupConnection() {
    if (conn) { try { conn.close(); } catch (e) {} conn = null; }
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
  }

  function backToHome(errorMsg) {
    cleanupConnection();
    showScreen("home");
    $("home-error").textContent = errorMsg || "";
  }

  // ---------------------------------------------------------------------
  // Hosting
  // ---------------------------------------------------------------------
  function startHosting() {
    myName = ($("name-input").value || "").trim() || "Player 1";
    $("home-error").textContent = "";
    showScreen("hostWait");
    $("host-status").textContent = "Setting up your room…";
    attemptCreatePeer(0);
  }

  function attemptCreatePeer(attempt) {
    if (attempt >= 5) {
      backToHome("Couldn't create a room right now. Please try again.");
      return;
    }
    roomCode = randomCode();
    peer = new Peer(PEER_PREFIX + roomCode, PEER_OPTS);

    let opened = false;
    peer.on("open", () => {
      // reconnect() re-emits "open" with the same ID, so only run the
      // first-time setup once - re-running it mid-game would wipe the score.
      if (opened) {
        setHostStatus(conn && conn.open ? "Connected." : "Waiting for your partner to join…");
        return;
      }
      opened = true;
      isHost = true;
      resetGameState();
      $("room-code-display").textContent = "WL-" + roomCode;
      setHostStatus("Waiting for your partner to join…");
    });

    peer.on("connection", (c) => {
      // Only refuse when a partner is actually connected. A `conn` that was
      // set by an earlier attempt but never opened (or has since closed) is
      // stale - refusing on that would reject the guest's every retry and
      // wedge the pairing permanently.
      if (conn && conn.open) { c.close(); return; }
      if (conn) { try { conn.close(); } catch (e) {} }
      conn = c;
      wireConnection();
    });

    peer.on("disconnected", () => {
      // Almost always caused by the phone suspending the tab while the host
      // switches apps to share the code. The room code is only registered
      // while the signaling socket is up, so reclaim it as soon as we can -
      // reconnect() keeps the same ID, so the shared code stays valid.
      if (!peer || peer.destroyed) return;
      setHostStatus("Reconnecting…");
      tryReconnect();
    });

    peer.on("error", (err) => {
      const type = err && err.type ? err.type : "unknown";
      if (type === "unavailable-id") {
        attemptCreatePeer(attempt + 1);
        return;
      }
      // Everything except a fatal server/browser problem is recoverable;
      // tearing the room down on a transient blip would invalidate the code
      // the host has already sent to their partner.
      if (type === "network" || type === "disconnected" || type === "peer-unavailable") {
        setHostStatus("Reconnecting…");
        tryReconnect();
        return;
      }
      backToHome("Connection error: " + type);
    });
  }

  function setHostStatus(text) {
    const el = $("host-status");
    if (el) el.textContent = text;
  }

  function tryReconnect() {
    if (!peer || peer.destroyed || !peer.disconnected) return;
    try { peer.reconnect(); } catch (e) { /* retried on next visibility change */ }
  }

  // A backgrounded tab gets frozen, so the reconnect above may not run until
  // the player returns to the app. Re-check whenever the page becomes visible.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (peer && !peer.destroyed && peer.disconnected) {
      if (isHost && screens.hostWait.classList.contains("active")) {
        setHostStatus("Reconnecting…");
      }
      tryReconnect();
    }
  });

  // ---------------------------------------------------------------------
  // Joining
  // ---------------------------------------------------------------------
  function startJoining(rawCode) {
    myName = ($("name-input").value || "").trim() || "Player 2";
    const code = normalizeCode(rawCode);
    if (!code) {
      $("home-error").textContent = "Enter a room code first.";
      return;
    }
    $("home-error").textContent = "";
    showScreen("joinWait");
    $("join-status").textContent = "Connecting…";

    peer = new Peer(PEER_PREFIX + "guest-" + randomCode(4), PEER_OPTS);

    // The host's room code only exists while their signaling socket is up, and
    // that socket drops whenever their phone backgrounds the tab (which is
    // exactly what happens while they're sharing the code). So rather than
    // failing on the first miss, keep retrying for a while - the host's peer
    // reclaims the same ID when they come back to the app.
    // A connection that is genuinely negotiating deserves patience; one aimed
    // at an unregistered ID fails fast and definitively (peer-unavailable),
    // so that case retries quickly instead of burning the full window.
    const ATTEMPT_MS = 15000;
    const RETRY_DELAY_MS = 2500;
    const MAX_ATTEMPTS = 8;
    let attempts = 0;
    let settled = false;
    let attemptTimer = null;
    let retryTimer = null;
    let lastError = "";

    const giveUp = (msg) => {
      if (settled) return;
      settled = true;
      clearTimeout(attemptTimer);
      clearTimeout(retryTimer);
      backToHome(lastError ? `${msg} (${lastError})` : msg);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      clearTimeout(attemptTimer);
      clearTimeout(retryTimer);
      resetGameState();
      wireConnection();
    };

    const scheduleRetry = () => {
      if (settled) return;
      clearTimeout(attemptTimer);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(tryConnect, RETRY_DELAY_MS);
    };

    const tryConnect = () => {
      if (settled || !peer || peer.destroyed) return;
      attempts++;
      if (attempts > MAX_ATTEMPTS) {
        giveUp("Couldn't reach that room. Make sure your partner still has the game open, then try again.");
        return;
      }
      $("join-status").textContent = attempts === 1
        ? "Connecting…"
        : `Still looking for the room… (attempt ${attempts} of ${MAX_ATTEMPTS})`;

      if (peer.disconnected) tryReconnect();

      const c = peer.connect(PEER_PREFIX + code, { reliable: true });
      conn = c;
      c.on("open", () => {
        if (c !== conn) return; // superseded by a later attempt
        succeed();
      });
      c.on("error", () => { /* handled by the retry timer */ });

      attemptTimer = setTimeout(() => {
        if (settled) return;
        if (c.open) return;
        try { c.close(); } catch (e) {}
        scheduleRetry();
      }, ATTEMPT_MS);
    };

    peer.on("open", () => {
      isHost = false;
      tryConnect();
    });

    peer.on("error", (err) => {
      const type = err && err.type ? err.type : "unknown";
      lastError = type;
      // peer-unavailable is definitive and fast: the ID isn't registered on
      // the broker right now. Retry sooner rather than waiting out the full
      // attempt window, since the host may be mid-reconnect.
      if (type === "peer-unavailable") {
        $("join-status").textContent =
          `Room not registered yet — retrying… (attempt ${attempts} of ${MAX_ATTEMPTS})`;
        scheduleRetry();
        return;
      }
      if (type === "network" || type === "disconnected") {
        tryReconnect();
        return;
      }
      giveUp("Connection error: " + type);
    });
  }

  // ---------------------------------------------------------------------
  // Shared connection wiring
  // ---------------------------------------------------------------------
  function wireConnection() {
    conn.on("data", handleMessage);
    conn.on("close", alertDisconnect);
    conn.on("error", alertDisconnect);

    const onOpen = () => {
      send({ type: "hello", name: myName });
      maybeStartFirstRound();
    };
    if (conn.open) onOpen();
    else conn.on("open", onOpen);

    showScreen("game");
    renderGame();
  }

  function maybeStartFirstRound() {
    if (round1Started || !isHost) return;
    round1Started = true;
    beginMyPsychicRound();
  }

  function alertDisconnect() {
    if (screens.game.classList.contains("active")) {
      const panel = $("game-panel");
      panel.innerHTML = `
        <p class="msg">Connection to ${escapeHtml(peerName)} was lost.</p>
        <button class="btn btn-primary btn-full" id="btn-back-home-2">Back to home</button>
      `;
      $("btn-back-home-2").addEventListener("click", () => backToHome());
    } else {
      backToHome("Your partner disconnected.");
    }
  }

  function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "hello":
        peerName = msg.name || peerName;
        $("peer-name-display").textContent = peerName;
        break;
      case "round_start":
        game.round = msg.round;
        game.pairIndex = msg.pairIndex;
        game.psychicIsMe = false;
        game.clue = "";
        game.guess = 50;
        game.target = null;
        game.phase = "guesser-wait-clue";
        renderGame();
        break;
      case "clue":
        game.clue = msg.clue;
        game.phase = "guesser-guessing";
        renderGame();
        break;
      case "guess":
        // I'm psychic; the opponent just submitted their guess.
        game.guess = msg.value;
        finalizeReveal();
        break;
      case "reveal":
        game.target = msg.target;
        game.guess = msg.guess;
        game.teamScore = msg.teamScore;
        game.phase = "reveal";
        renderGame();
        break;
    }
  }

  // ---------------------------------------------------------------------
  // Game flow
  // ---------------------------------------------------------------------
  function beginMyPsychicRound() {
    game.pairIndex = Math.floor(Math.random() * WORD_PAIRS.length);
    game.target = Math.max(2, Math.min(98, Math.round(Math.random() * 100)));
    game.psychicIsMe = true;
    game.clue = "";
    game.phase = "psychic-clue";
    send({ type: "round_start", round: game.round, pairIndex: game.pairIndex });
    renderGame();
  }

  function sendClue(clueText) {
    game.clue = clueText;
    game.phase = "psychic-wait";
    send({ type: "clue", clue: clueText });
    renderGame();
  }

  function submitGuess() {
    game.phase = "guesser-wait-reveal";
    send({ type: "guess", value: game.guess });
    renderGame();
  }

  function finalizeReveal() {
    const points = scoreForGuess(game.target, game.guess);
    game.teamScore += points;
    game.phase = "reveal";
    send({ type: "reveal", target: game.target, guess: game.guess, teamScore: game.teamScore });
    renderGame();
  }

  function advanceRound() {
    game.round += 1;
    if (game.psychicIsMe) {
      // I was psychic; now I guess, and wait for the new round_start.
      game.psychicIsMe = false;
      game.phase = "idle";
      renderGame();
    } else {
      // I was guessing; now it's my turn to be psychic.
      beginMyPsychicRound();
    }
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function renderGame() {
    $("team-score").textContent = game.teamScore;
    $("round-num").textContent = game.round;
    $("peer-name-display").textContent = peerName;

    const dialContainer = $("dial-container");
    const panel = $("game-panel");
    const pair = game.pairIndex >= 0 ? WORD_PAIRS[game.pairIndex] : ["", ""];
    $("label-left").textContent = pair[0];
    $("label-right").textContent = pair[1];

    switch (game.phase) {
      case "idle": {
        renderDial(dialContainer, { target: null, guess: 50, interactive: false });
        panel.innerHTML = `<p class="msg">Waiting for ${escapeHtml(peerName)} to start round ${game.round}…</p>`;
        break;
      }

      case "psychic-clue": {
        renderDial(dialContainer, { target: game.target, guess: game.target, interactive: false });
        panel.innerHTML = `
          <p class="msg">You're the psychic. Give a clue that points to your target on the dial.</p>
          <input type="text" id="clue-input" maxlength="60" placeholder="Type your one-word or short clue">
          <button class="btn btn-primary btn-full" id="btn-send-clue">Send clue</button>
        `;
        const input = $("clue-input");
        input.focus();
        const trySubmit = () => {
          const v = input.value.trim();
          if (v) sendClue(v);
        };
        $("btn-send-clue").addEventListener("click", trySubmit);
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") trySubmit(); });
        break;
      }

      case "psychic-wait": {
        renderDial(dialContainer, { target: game.target, guess: game.target, interactive: false });
        panel.innerHTML = `
          <p class="clue-text">"${escapeHtml(game.clue)}"</p>
          <p class="msg">Waiting for ${escapeHtml(peerName)} to guess…</p>
        `;
        break;
      }

      case "guesser-wait-clue": {
        renderDial(dialContainer, { target: null, guess: 50, interactive: false });
        panel.innerHTML = `<p class="msg">${escapeHtml(peerName)} is thinking of a clue…</p>`;
        break;
      }

      case "guesser-guessing": {
        renderDial(dialContainer, {
          target: null,
          guess: game.guess,
          interactive: true,
          onChange: (v) => { game.guess = v; },
        });
        panel.innerHTML = `
          <p class="clue-text">"${escapeHtml(game.clue)}"</p>
          <p class="msg">Drag the dial to where you think the clue points, then submit.</p>
          <button class="btn btn-primary btn-full" id="btn-submit-guess">Submit guess</button>
        `;
        $("btn-submit-guess").addEventListener("click", submitGuess);
        break;
      }

      case "guesser-wait-reveal": {
        renderDial(dialContainer, { target: null, guess: game.guess, interactive: false });
        panel.innerHTML = `<p class="msg">Guess locked in. Waiting for the reveal…</p>`;
        break;
      }

      case "reveal": {
        renderDial(dialContainer, { target: game.target, guess: game.guess, interactive: false });
        const points = scoreForGuess(game.target, game.guess);
        panel.innerHTML = `
          <p class="clue-text">"${escapeHtml(game.clue)}"</p>
          <div class="reveal-row">
            <div class="reveal-stat"><span class="num">${game.target}</span><span class="lab">target</span></div>
            <div class="reveal-stat"><span class="num">${game.guess}</span><span class="lab">guess</span></div>
            <div class="reveal-stat"><span class="num" style="color:var(--gold)">+${points}</span><span class="lab">points</span></div>
          </div>
        `;
        if (!game.psychicIsMe) {
          // I was the guesser this round, so I'm psychic next round.
          const btn = document.createElement("button");
          btn.className = "btn btn-secondary btn-full";
          btn.textContent = "Start round " + (game.round + 1) + " (you're the psychic)";
          btn.addEventListener("click", advanceRound);
          panel.appendChild(btn);
        } else {
          const p = document.createElement("p");
          p.className = "reveal-points";
          p.textContent = `Waiting for ${peerName} to start round ${game.round + 1}…`;
          panel.appendChild(p);
        }
        break;
      }
    }
  }

  // ---------------------------------------------------------------------
  // Clipboard helpers
  // ---------------------------------------------------------------------
  function copyText(text, btn) {
    const done = () => {
      const original = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = original; }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
    done();
  }

  // ---------------------------------------------------------------------
  // Event bindings
  // ---------------------------------------------------------------------
  $("btn-host").addEventListener("click", startHosting);
  $("btn-join").addEventListener("click", () => startJoining($("join-code-input").value));
  $("join-code-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") startJoining($("join-code-input").value);
  });
  $("btn-cancel-host").addEventListener("click", () => backToHome());
  $("btn-cancel-join").addEventListener("click", () => backToHome());
  $("btn-leave").addEventListener("click", () => {
    if (confirm("Leave this game?")) backToHome();
  });

  const shareUrl = () => `${location.origin}${location.pathname}?room=${roomCode}`;

  $("btn-copy-code").addEventListener("click", () => copyText("WL-" + roomCode, $("btn-copy-code")));
  $("btn-copy-link").addEventListener("click", () => copyText(shareUrl(), $("btn-copy-link")));

  // The native share sheet is an overlay rather than an app switch, so the
  // page is far less likely to be suspended (and lose the room) than if the
  // host leaves to paste the code into a messaging app themselves.
  if (navigator.share) {
    const shareBtn = $("btn-share");
    shareBtn.hidden = false;
    shareBtn.addEventListener("click", () => {
      navigator.share({
        title: "Wavelength",
        text: `Join my Wavelength game — room code WL-${roomCode}`,
        url: shareUrl(),
      }).catch(() => { /* user dismissed the sheet */ });
    });
  }

  // Prefill join code from a shared link (?room=CODE)
  const params = new URLSearchParams(location.search);
  const roomParam = params.get("room");
  if (roomParam) $("join-code-input").value = roomParam.toUpperCase();
})();
