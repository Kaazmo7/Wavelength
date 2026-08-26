(() => {
  "use strict";

  const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O/1/I
  const PEER_PREFIX = "wavelength-";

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
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^WL/, "");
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
    peer = new Peer(PEER_PREFIX + roomCode, { debug: 0 });

    peer.on("open", () => {
      isHost = true;
      resetGameState();
      $("room-code-display").textContent = "WL-" + roomCode;
      $("host-status").textContent = "Waiting for your partner to join…";
    });

    peer.on("connection", (c) => {
      if (conn) { c.close(); return; } // already have a partner
      conn = c;
      wireConnection();
    });

    peer.on("error", (err) => {
      if (err && err.type === "unavailable-id") {
        attemptCreatePeer(attempt + 1);
        return;
      }
      backToHome("Connection error: " + (err && err.type ? err.type : "unknown"));
    });
  }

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

    peer = new Peer(PEER_PREFIX + "guest-" + randomCode(4), { debug: 0 });

    peer.on("open", () => {
      isHost = false;
      conn = peer.connect(PEER_PREFIX + code, { reliable: true });

      const failTimer = setTimeout(() => {
        if (!(conn && conn.open)) {
          backToHome("Couldn't find a room with that code. Double-check it and try again.");
        }
      }, 12000);

      conn.on("open", () => {
        clearTimeout(failTimer);
        resetGameState();
        wireConnection();
      });
      conn.on("error", () => {
        clearTimeout(failTimer);
        backToHome("Couldn't connect. Ask your partner for a fresh room code.");
      });
    });

    peer.on("error", (err) => {
      backToHome("Connection error: " + (err && err.type ? err.type : "unknown"));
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

  $("btn-copy-code").addEventListener("click", () => copyText("WL-" + roomCode, $("btn-copy-code")));
  $("btn-copy-link").addEventListener("click", () => {
    const url = `${location.origin}${location.pathname}?room=${roomCode}`;
    copyText(url, $("btn-copy-link"));
  });

  // Prefill join code from a shared link (?room=CODE)
  const params = new URLSearchParams(location.search);
  const roomParam = params.get("room");
  if (roomParam) $("join-code-input").value = roomParam.toUpperCase();
})();
