// Semicircle "wavelength dial" widget. Value domain is 0-100, mapped onto
// a half-circle from left (0) to right (100), matching the physical
// board game's dial. Renders fresh markup on every state change - the
// game only re-renders a handful of times per round, so this keeps the
// code simple instead of doing incremental DOM diffing.

const DIAL_CX = 200;
const DIAL_CY = 195;
const DIAL_R_OUTER = 178;
const DIAL_R_TRACK_INNER = 150;
const DIAL_HUB_R = 14;

const SCORE_ZONES = [
  { halfWidth: 3, points: 4, color: "#ffcc4d" },
  { halfWidth: 6, points: 3, color: "#ff9a4d" },
  { halfWidth: 10, points: 2, color: "#4d9fff" },
];

function scoreForGuess(target, guess) {
  const d = Math.abs(target - guess);
  for (const zone of SCORE_ZONES) {
    if (d <= zone.halfWidth) return zone.points;
  }
  return 0;
}

function dialPoint(value, radius) {
  const angle = Math.PI * (1 - value / 100);
  return [DIAL_CX + radius * Math.cos(angle), DIAL_CY - radius * Math.sin(angle)];
}

function dialValueFromXY(x, y) {
  const dx = x - DIAL_CX;
  const dy = y - DIAL_CY;
  let angle = Math.atan2(-dy, dx);
  if (angle < 0) angle = dy <= 0 ? 0 : Math.PI; // pointer below the baseline: snap to nearest end
  angle = Math.max(0, Math.min(Math.PI, angle));
  return Math.round(100 * (1 - angle / Math.PI));
}

function sectorPathD(centerValue, halfWidth, rOuter) {
  const v0 = Math.max(0, centerValue - halfWidth);
  const v1 = Math.min(100, centerValue + halfWidth);
  if (v1 <= v0) return "";
  const [x0, y0] = dialPoint(v0, rOuter);
  const [x1, y1] = dialPoint(v1, rOuter);
  return `M ${DIAL_CX} ${DIAL_CY} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rOuter} ${rOuter} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}

/**
 * Renders the dial into `container`.
 * opts:
 *   target: number|null   - shown as colored scoring zones + pin (psychic/reveal views)
 *   guess: number|null    - the needle position (guesser's current pick, or final guess on reveal)
 *   interactive: bool     - whether the needle can be dragged
 *   onChange(value): fn   - called live while dragging (only if interactive)
 */
function renderDial(container, opts) {
  const { target = null, guess = 50, interactive = false, onChange = () => {} } = opts;

  if (container._dialCleanup) {
    container._dialCleanup();
    container._dialCleanup = null;
  }
  container.innerHTML = "";
  const svg = svgEl("svg", { viewBox: "0 0 400 220", "aria-hidden": "true" });

  // Base track
  const [lx, ly] = dialPoint(0, DIAL_R_OUTER);
  const [rx, ry] = dialPoint(100, DIAL_R_OUTER);
  svg.appendChild(svgEl("path", {
    d: `M ${lx.toFixed(2)} ${ly.toFixed(2)} A ${DIAL_R_OUTER} ${DIAL_R_OUTER} 0 0 1 ${rx.toFixed(2)} ${ry.toFixed(2)}`,
    fill: "none",
    stroke: "rgba(255,255,255,0.18)",
    "stroke-width": "3",
  }));

  // Scoring zones (widest first, so narrower ones layer on top)
  if (target !== null) {
    for (let i = SCORE_ZONES.length - 1; i >= 0; i--) {
      const zone = SCORE_ZONES[i];
      const d = sectorPathD(target, zone.halfWidth, DIAL_R_OUTER);
      if (!d) continue;
      svg.appendChild(svgEl("path", { d, fill: zone.color, opacity: "0.85" }));
    }
    // Target pin line
    const [tx, ty] = dialPoint(target, DIAL_R_OUTER + 6);
    svg.appendChild(svgEl("line", {
      x1: DIAL_CX, y1: DIAL_CY, x2: tx.toFixed(2), y2: ty.toFixed(2),
      stroke: "#ffffff", "stroke-width": "2", "stroke-dasharray": "2 3",
    }));
  } else {
    // Neutral track fill so the guesser doesn't see any hint of the target
    svg.appendChild(svgEl("path", {
      d: `${sectorPathD(50, 50, DIAL_R_OUTER)}`,
      fill: "rgba(255,255,255,0.05)",
    }));
  }

  // Tick marks at 0/25/50/75/100
  [0, 25, 50, 75, 100].forEach((v) => {
    const [x1, y1] = dialPoint(v, DIAL_R_TRACK_INNER - 6);
    const [x2, y2] = dialPoint(v, DIAL_R_OUTER + 2);
    svg.appendChild(svgEl("line", {
      x1: x1.toFixed(2), y1: y1.toFixed(2), x2: x2.toFixed(2), y2: y2.toFixed(2),
      stroke: "rgba(255,255,255,0.25)", "stroke-width": v === 50 ? 2 : 1,
    }));
  });

  // Needle (guess)
  const needleGroup = svgEl("g", {});
  const needleLine = svgEl("line", {
    x1: DIAL_CX, y1: DIAL_CY, stroke: "#ffffff", "stroke-width": "4", "stroke-linecap": "round",
  });
  const needleKnob = svgEl("circle", {
    r: interactive ? 16 : 9, fill: "#ffffff", stroke: "#241a4d", "stroke-width": "2",
  });
  needleGroup.appendChild(needleLine);
  needleGroup.appendChild(needleKnob);
  svg.appendChild(needleGroup);

  function setNeedle(value) {
    const [nx, ny] = dialPoint(value, DIAL_R_OUTER - 4);
    needleLine.setAttribute("x2", nx.toFixed(2));
    needleLine.setAttribute("y2", ny.toFixed(2));
    needleKnob.setAttribute("cx", nx.toFixed(2));
    needleKnob.setAttribute("cy", ny.toFixed(2));
  }
  setNeedle(guess);

  // Hub
  svg.appendChild(svgEl("circle", {
    cx: DIAL_CX, cy: DIAL_CY, r: DIAL_HUB_R, fill: "#241a4d", stroke: "rgba(255,255,255,0.4)", "stroke-width": "2",
  }));

  container.appendChild(svg);

  if (interactive) {
    // Needle position is updated in place while dragging (setNeedle), so a
    // single set of listeners survives the whole gesture instead of being
    // torn down and rebuilt on every pointermove.
    let dragging = false;
    const toSvgCoords = (clientX, clientY) => {
      const r = svg.getBoundingClientRect();
      const x = ((clientX - r.left) / r.width) * 400;
      const y = ((clientY - r.top) / r.height) * 220;
      return [x, y];
    };
    const update = (clientX, clientY) => {
      const [x, y] = toSvgCoords(clientX, clientY);
      const value = dialValueFromXY(x, y);
      setNeedle(value);
      onChange(value);
    };
    const onDown = (e) => {
      dragging = true;
      const p = e.touches ? e.touches[0] : e;
      update(p.clientX, p.clientY);
      e.preventDefault();
    };
    const onMove = (e) => {
      if (!dragging) return;
      const p = e.touches ? e.touches[0] : e;
      update(p.clientX, p.clientY);
      e.preventDefault();
    };
    const onUp = () => { dragging = false; };

    svg.addEventListener("mousedown", onDown);
    svg.addEventListener("touchstart", onDown, { passive: false });
    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchend", onUp);

    // Store cleanup so the caller can detach listeners when re-rendering
    container._dialCleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchend", onUp);
    };
  }
}
