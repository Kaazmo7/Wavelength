(() => {
  "use strict";

  // Ambiguous glyphs (0/O, 1/I) are out, and so are W and L: codes are shown
  // to players as "WL-XXXXX", so keeping W/L out of the alphabet means a
  // leading "WL" is always the display prefix and never part of the code.
  const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVXYZ";

  // ICE servers live in js/iceconfig.js, shared with debug.html.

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
  //
  // Signaling runs over Trystero, which joins a named room across a pool of
  // redundant public relays. That replaces the previous single-broker setup,
  // where the whole game depended on one server staying reachable - and it
  // removes the "host must stay registered" failure entirely: a room is a
  // topic both players subscribe to, not an ID one player has to hold open.
  // A phone that suspends its tab simply rejoins when it wakes up.
  // ---------------------------------------------------------------------
  const APP_ID = WL_APP_ID;

  let room = null;
  let sendMsg = null;
  let partnerId = null;
  let isHost = false;
  let myName = "";
  let peerName = "Your partner";
  let roomCode = "";
  let round1Started = false;
  let waitHintTimer = null;

  // ---------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------
  const MAX_ROUNDS = 10;

  const game = {
    round: 1,
    teamScore: 0,
    psychicIsMe: false,
    pairIndex: -1,
    target: null,  // known only while I'm psychic, or after reveal
    clue: "",
    guess: 50,
    phase: "idle", // idle | psychic-clue | psychic-wait | guesser-wait-clue | guesser-guessing | guesser-wait-reveal | reveal | final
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
    if (sendMsg && partnerId) {
      try { sendMsg(msg); } catch (e) { /* partner dropped mid-send */ }
    }
  }

  function cleanupConnection() {
    clearTimeout(waitHintTimer);
    waitHintTimer = null;
    partnerId = null;
    sendMsg = null;
    if (room) {
      try { room.leave(); } catch (e) {}
      room = null;
    }
  }

  function backToHome(errorMsg) {
    cleanupConnection();
    showScreen("home");
    $("home-error").textContent = errorMsg || "";
  }

  // Chooses the signaling strategy. Nostr is the default (largest relay
  // pool); ?relay=mqtt switches to public MQTT brokers if a network turns
  // out to block the nostr relays.
  function joinSignalingRoom(code) {
    const strategy = new URLSearchParams(location.search).get("relay");
    const join = strategy === "mqtt"
      ? window.Trystero.joinRoomMqtt
      : window.Trystero.joinRoomNostr;
    return join(
      { appId: APP_ID, rtcConfig: { iceServers: WL_ICE_SERVERS } },
      "wl" + code
    );
  }

  // ---------------------------------------------------------------------
  // Hosting / joining
  //
  // Both sides run the same path: join the room, then wait for the other
  // player to appear. The only asymmetry is who starts round one.
  // ---------------------------------------------------------------------
  function startHosting() {
    myName = ($("name-input").value || "").trim() || "Player 1";
    $("home-error").textContent = "";
    isHost = true;
    roomCode = randomCode();

    showScreen("hostWait");
    $("room-code-display").textContent = "WL-" + roomCode;
    setHostStatus("Waiting for your partner to join…");

    enterRoom(roomCode, (msg) => setHostStatus(msg));
  }

  function startJoining(rawCode) {
    myName = ($("name-input").value || "").trim() || "Player 2";
    const code = normalizeCode(rawCode);
    if (!code) {
      $("home-error").textContent = "Enter a room code first.";
      return;
    }
    $("home-error").textContent = "";
    isHost = false;
    roomCode = code;

    showScreen("joinWait");
    $("join-status").textContent = "Connecting…";

    enterRoom(code, (msg) => { $("join-status").textContent = msg; });
  }

  function enterRoom(code, setStatus) {
    cleanupConnection();
    resetGameState();

    try {
      room = joinSignalingRoom(code);
    } catch (e) {
      backToHome("Couldn't start a connection: " + (e && e.message ? e.message : "unknown"));
      return;
    }

    const msgAction = room.makeAction("msg");
    sendMsg = msgAction.send;
    msgAction.onMessage = (data) => handleMessage(data);

    room.onPeerJoin = (id) => {
      if (partnerId) return; // a two-player game; ignore extra arrivals
      partnerId = id;
      clearTimeout(waitHintTimer);
      showScreen("game");
      renderGame();
      send({ type: "hello", name: myName });
      maybeStartFirstRound();
    };

    room.onPeerLeave = (id) => {
      if (id !== partnerId) return;
      partnerId = null;
      alertDisconnect();
    };

    // There's no "room not found" to detect - an unused code is simply an
    // empty room - so instead of failing, keep waiting and nudge the player
    // to re-check the code.
    clearTimeout(waitHintTimer);
    waitHintTimer = setTimeout(() => {
      if (partnerId) return;
      setStatus(isHost
        ? "Still waiting… make sure they typed the code exactly."
        : "Still waiting… double-check the code, and that your partner has the game open.");
    }, 40000);
  }

  function setHostStatus(text) {
    const el = $("host-status");
    if (el) el.textContent = text;
  }

  // Phones drop the relay sockets when a tab is backgrounded - which is
  // exactly what happens while a player switches apps to share the code.
  // Rejoining on return re-announces us to anyone already waiting in the
  // room, so the pairing completes instead of both sides sitting idle.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (!room || partnerId) return; // mid-game or already paired: leave it alone
    const waiting = screens.hostWait.classList.contains("active") ||
                    screens.joinWait.classList.contains("active");
    if (!waiting || !roomCode) return;
    enterRoom(roomCode, isHost ? setHostStatus : (m) => { $("join-status").textContent = m; });
  });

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
        if (game.round >= MAX_ROUNDS) {
          const btn = document.createElement("button");
          btn.className = "btn btn-primary btn-full";
          btn.textContent = "See final score";
          btn.addEventListener("click", () => { game.phase = "final"; renderGame(); });
          panel.appendChild(btn);
        } else if (!game.psychicIsMe) {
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

      case "final": {
        renderDial(dialContainer, { target: null, guess: 50, interactive: false });
        const maxScore = MAX_ROUNDS * 4;
        panel.innerHTML = `
          <p class="msg">Game over! You played ${MAX_ROUNDS} rounds with ${escapeHtml(peerName)}.</p>
          <div class="reveal-row">
            <div class="reveal-stat"><span class="num" style="color:var(--gold)">${game.teamScore}</span><span class="lab">final score</span></div>
            <div class="reveal-stat"><span class="num">${maxScore}</span><span class="lab">max possible</span></div>
          </div>
          <button class="btn btn-primary btn-full" id="btn-final-home">Back to home</button>
        `;
        $("btn-final-home").addEventListener("click", () => backToHome());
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

  // Nicer than copy-paste on a phone: opens the OS share sheet directly.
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
