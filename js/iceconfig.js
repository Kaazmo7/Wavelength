// Shared connection settings, used by both the game and the diagnostics page
// so the two can't drift apart.
//
// Two phones on different mobile networks are usually behind carrier-grade
// NAT, where STUN alone can't negotiate a direct route. The TURN entries relay
// the connection as a fallback when no direct path can be found. These are
// free public servers (best effort) - for heavy use, swap in your own TURN
// credentials from a provider like Metered, Twilio, or self-hosted coturn.
const WL_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  {
    urls: "turn:openrelay.metered.ca:80",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:443",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    // TCP/443 looks like ordinary HTTPS, so it survives restrictive firewalls
    // that block UDP entirely.
    urls: "turn:openrelay.metered.ca:443?transport=tcp",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

const WL_PEER_OPTS = {
  debug: 0,
  config: { iceServers: WL_ICE_SERVERS },
};

const WL_PEER_PREFIX = "wavelength-";
