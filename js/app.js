/* Apple-Grams — a Bananagrams-style word game.
 *
 * Fully static: one player "hosts" the game in their browser and acts as the
 * authoritative server; everyone else connects peer-to-peer over WebRTC data
 * channels (PeerJS, using the free public PeerJS broker only for signaling).
 */
"use strict";

/* ================= constants ================= */

// Standard 144-tile Bananagrams letter distribution.
const DISTRIBUTION = {
  A:13, B:3, C:3, D:6, E:18, F:3, G:4, H:3, I:12, J:2, K:2, L:5, M:3,
  N:8, O:11, P:3, Q:2, R:9, S:6, T:9, U:6, V:3, W:3, X:2, Y:3, Z:2,
};
const STARTING_TILES = 21;
const MAX_PLAYERS = 4;
const BOARD_SIZE = 45;                 // 45x45 playing grid
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no confusable chars
const PEER_PREFIX = "applegrams-v1-";

/* ================= tiny utils ================= */

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fullBag() {
  const bag = [];
  for (const [letter, n] of Object.entries(DISTRIBUTION))
    for (let i = 0; i < n; i++) bag.push(letter);
  return shuffle(bag);
}

function randCode(len, alphabet) {
  let s = "";
  for (let i = 0; i < len; i++)
    s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

function toast(text, big) {
  const t = el("div", "toast" + (big ? " big" : ""), text);
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), big ? 4000 : 2500);
}

// Trailing-edge throttle: fires at most once per `ms`, always with latest call.
function throttle(fn, ms) {
  let timer = null, pending = false;
  return function run() {
    if (timer) { pending = true; return; }
    fn();
    timer = setTimeout(() => {
      timer = null;
      if (pending) { pending = false; run(); }
    }, ms);
  };
}

/* ================= identity ================= */

const myId = localStorage.getItem("ag-pid") ||
  (() => { const id = randCode(10, "abcdefghijklmnopqrstuvwxyz0123456789");
           localStorage.setItem("ag-pid", id); return id; })();

function myName() { return $("#name-input").value.trim().slice(0, 16); }

/* ================= client-side state ================= */

// My own tiles. `board` maps "r,c" -> letter; `rack` is loose letters in hand.
const MY = { board: new Map(), rack: [] };

let GAME = null;          // latest snapshot from the host (or built by us if hosting)
let lastEventSeq = 0;     // for toasting host events exactly once
let selectedTile = null;  // {type:'rack', idx} | {type:'board', r, c} for click-to-move
let isHost = false;
let guestConn = null;     // guest's DataConnection to the host
let peer = null;
let reconnectTimer = null;
let intentionalClose = false;

/* ================= host logic ================= */

const HOST = {
  active: false,
  code: null,
  seq: 0,
  bag: [],
  phase: "lobby",          // lobby | play | over
  winner: null,
  event: null,             // {n, text} — last announcement, toasted by clients
  players: new Map(),      // pid -> {id, name, conn, connected, out, board, rack}

  start(code) {
    this.active = true;
    isHost = true;
    this.code = code;
    if (!this.players.has(myId)) {
      this.players.set(myId, {
        id: myId, name: myName(), conn: null, connected: true,
        out: false, board: [], rack: [],
      });
    }
  },

  announce(text, big) {
    this.event = { n: ++this.seq, text, big: !!big };
  },

  activePlayers() {
    return [...this.players.values()].filter((p) => !p.out);
  },

  snapshot() {
    return {
      t: "game",
      code: this.code,
      phase: this.phase,
      bagCount: this.bag.length,
      winner: this.winner,
      hostId: myId,
      ev: this.event,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, connected: p.connected, out: p.out,
        rackCount: p.rack.length, board: p.board,
      })),
    };
  },

  broadcast() {
    const snap = this.snapshot();
    for (const p of this.players.values())
      if (p.conn && p.connected) {
        try { p.conn.send(snap); } catch (e) { /* conn died; close event follows */ }
      }
    applySnapshot(snap);  // host renders the same snapshot as everyone else
    this.save();
  },

  save() {
    try {
      localStorage.setItem("ag-host", JSON.stringify({
        code: this.code, seq: this.seq, bag: this.bag, phase: this.phase,
        winner: this.winner, hostName: this.players.get(myId)?.name,
        players: [...this.players.values()].map((p) => ({
          id: p.id, name: p.name, out: p.out, board: p.board, rack: p.rack,
        })),
      }));
    } catch (e) { /* storage full/blocked — resume just won't work */ }
  },

  restore(saved) {
    this.code = saved.code;
    this.seq = saved.seq;
    this.bag = saved.bag;
    this.phase = saved.phase;
    this.winner = saved.winner;
    for (const p of saved.players) {
      this.players.set(p.id, {
        ...p, conn: null, connected: p.id === myId,
      });
    }
    // Restore the host's own tiles into local hand state.
    const me = this.players.get(myId);
    if (me) {
      MY.board = new Map(me.board.map(([r, c, L]) => [r + "," + c, L]));
      MY.rack = [...me.rack];
    }
  },

  /* ----- inbound guest messages ----- */

  onConnection(conn) {
    conn.on("data", (d) => this.onData(conn, d));
    conn.on("close", () => this.onClose(conn));
    conn.on("error", () => this.onClose(conn));
  },

  onData(conn, d) {
    if (!d || typeof d !== "object") return;
    if (d.t === "hello") return this.onHello(conn, d);
    const pid = conn._agPid;
    if (!pid || !this.players.has(pid)) return;
    if (d.t === "state") this.onState(pid, d.board, d.rack);
    else if (d.t === "peel") {
      // Peel/dump carry the sender's latest state so the decision never
      // races the throttled state sync.
      this.onState(pid, d.board, d.rack);
      this.onPeel(pid);
    } else if (d.t === "dump") {
      this.onState(pid, d.board, d.rack);
      this.onDump(pid, d.letter);
    }
  },

  onHello(conn, d) {
    const name = String(d.name || "Player").slice(0, 16);
    const existing = this.players.get(d.playerId);
    if (existing) {
      // Rejoin: reattach the connection and hand their tiles back.
      if (existing.conn && existing.conn !== conn) {
        try { existing.conn.close(); } catch (e) {}
      }
      existing.conn = conn;
      existing.connected = true;
      existing.name = name || existing.name;
      conn._agPid = existing.id;
      conn.send({ t: "joined", you: existing.id,
        restore: this.phase !== "lobby"
          ? { board: existing.board, rack: existing.rack } : null });
      this.announce(`${existing.name} reconnected`);
      this.broadcast();
      return;
    }
    if (this.phase !== "lobby") {
      conn.send({ t: "reject", msg: "A game is already in progress — ask the host to start a new one." });
      setTimeout(() => conn.close(), 500);
      return;
    }
    if (this.players.size >= MAX_PLAYERS) {
      conn.send({ t: "reject", msg: "Game is full (4 players max)." });
      setTimeout(() => conn.close(), 500);
      return;
    }
    const p = { id: d.playerId, name, conn, connected: true, out: false, board: [], rack: [] };
    this.players.set(p.id, p);
    conn._agPid = p.id;
    conn.send({ t: "joined", you: p.id, restore: null });
    this.announce(`${name} joined the game`);
    this.broadcast();
  },

  onClose(conn) {
    const pid = conn._agPid;
    const p = pid && this.players.get(pid);
    if (!p || p.conn !== conn) return;
    p.connected = false;
    if (this.phase === "lobby") {
      this.players.delete(pid); // in the lobby, leaving means leaving
      this.announce(`${p.name} left`);
    } else {
      this.announce(`${p.name} disconnected — they can rejoin with the same link`);
    }
    this.broadcast();
  },

  onState(pid, board, rack) {
    const p = this.players.get(pid);
    if (!p) return;
    if (Array.isArray(board)) p.board = board;
    if (Array.isArray(rack)) p.rack = rack;
    this.broadcastSoon();
  },

  onPeel(pid) {
    const p = this.players.get(pid);
    if (!p || this.phase !== "play" || p.out) return;
    if (p.rack.length > 0 || p.board.length === 0) return; // stale click
    const active = this.activePlayers();
    if (this.bag.length < active.length) {
      // Endgame: using your last tile wins.
      this.phase = "over";
      this.winner = pid;
      this.announce(`🍎 ${p.name} called APPLES! 🍎`, true);
      this.broadcast();
      return;
    }
    for (const q of active) this.dealTo(q, 1, "peel");
    this.announce(`${p.name} peeled — everyone draws a tile!`);
    this.broadcast();
  },

  onDump(pid, letter) {
    const p = this.players.get(pid);
    if (!p || this.phase !== "play" || p.out) return;
    if (this.bag.length < 3) {
      this.sendTo(p, { t: "reject", msg: "Not enough tiles left in the pouch to dump.", returnLetter: letter });
      return;
    }
    // Bury the dumped letter back in the bag at a random spot.
    this.bag.splice(Math.floor(Math.random() * (this.bag.length + 1)), 0, letter);
    this.dealTo(p, 3, "dump");
    this.announce(`${p.name} dumped a tile`);
    this.broadcast();
  },

  /* ----- host actions ----- */

  sendTo(p, msg) {
    if (p.id === myId) return handleHostMessage(msg);
    if (p.conn && p.connected) {
      try { p.conn.send(msg); } catch (e) {}
    }
  },

  dealTo(p, n, reason) {
    const letters = this.bag.splice(0, n);
    if (!letters.length) return;
    // Record in the host's ledger too, so disconnected players keep accruing
    // peel tiles and get everything back on rejoin.
    if (p.id !== myId) p.rack.push(...letters);
    this.sendTo(p, { t: "deal", letters, reason });
  },

  startGame() {
    if (this.phase === "play") return;
    this.bag = fullBag();
    this.phase = "play";
    this.winner = null;
    for (const p of this.players.values()) {
      p.out = false;
      p.board = [];
      p.rack = [];
    }
    clearMyTiles();
    for (const p of this.players.values()) this.dealTo(p, STARTING_TILES, "start");
    this.announce("🍏 SPLIT! Build your grid!", true);
    this.broadcast();
  },

  newGame() {
    this.phase = "lobby";
    this.winner = null;
    // Drop players who never came back, so the lobby list is honest.
    for (const [pid, p] of this.players)
      if (!p.connected && pid !== myId) this.players.delete(pid);
    clearMyTiles();
    this.announce("Back to the lobby — ready for another round?");
    this.broadcast();
  },

  rottenApple() {
    if (this.phase !== "over" || !this.winner) return;
    const cheat = this.players.get(this.winner);
    if (!cheat) return;
    // Their tiles go back in the pouch; they're out; everyone else plays on.
    const tiles = [...cheat.board.map(([, , L]) => L), ...cheat.rack];
    this.bag.push(...tiles);
    shuffle(this.bag);
    cheat.out = true;
    cheat.board = [];
    cheat.rack = [];
    if (this.winner === myId) clearMyTiles();
    this.sendTo(cheat, { t: "eliminated" });
    this.winner = null;
    this.phase = "play";
    this.announce(`🤢 Rotten apple! ${cheat.name} is out — play on!`, true);
    this.broadcast();
  },
};

HOST.broadcastSoon = throttle(() => HOST.broadcast(), 200);

/* ================= networking ================= */

function newPeer(id) {
  // Default: the free public PeerJS broker. A self-hosted broker can be set
  // with: localStorage.setItem("ag-peer-server",
  //   JSON.stringify({host:"example.com", port:443, path:"/", secure:true}))
  let opts = { debug: 1 };
  try {
    const o = JSON.parse(localStorage.getItem("ag-peer-server"));
    if (o && o.host) opts = { ...o, debug: 1 };
  } catch (e) {}
  return new Peer(id, opts);
}

function startHosting(resume) {
  const saved = resume ? JSON.parse(localStorage.getItem("ag-host")) : null;
  const code = saved ? saved.code : randCode(5, CODE_ALPHABET);
  $("#host-status").textContent = "Setting up the game…";
  let attempts = 0;

  const open = () => {
    peer = newPeer(PEER_PREFIX + code);
    peer.on("open", () => {
      HOST.start(code);
      if (saved) {
        HOST.restore(saved);
        toast("Game restored — waiting for players to reconnect");
      }
      peer.on("connection", (conn) => HOST.onConnection(conn));
      HOST.broadcast();
    });
    peer.on("disconnected", () => { try { peer.reconnect(); } catch (e) {} });
    peer.on("error", (err) => {
      if (err.type === "unavailable-id" && resume && attempts < 8) {
        // Old session's ID hasn't timed out on the broker yet — wait it out.
        attempts++;
        $("#host-status").textContent = `Reclaiming game ${code}… (try ${attempts})`;
        setTimeout(open, 3000);
      } else if (err.type === "unavailable-id") {
        startHosting(false); // fresh game, fresh code
      } else if (err.type === "network" || err.type === "server-error") {
        $("#host-status").textContent = "Can't reach the connection service — check your internet and try again.";
      } else {
        console.error(err);
        $("#host-status").textContent = "Connection error: " + err.type;
      }
    });
  };
  open();
}

function joinGame(code) {
  code = code.trim().toUpperCase();
  if (!code) return;
  intentionalClose = false;
  $("#join-status").textContent = "Connecting…";
  if (!peer || peer.destroyed) {
    peer = newPeer(undefined);
    peer.on("disconnected", () => { try { peer.reconnect(); } catch (e) {} });
    peer.on("error", (err) => {
      if (err.type === "peer-unavailable") {
        $("#join-status").textContent = "Game not found — is the host's tab still open?";
        setConnStatus(false);
        scheduleReconnect(code);
      } else if (err.type === "network" || err.type === "server-error") {
        $("#join-status").textContent = "Can't reach the connection service — check your internet.";
      }
    });
    peer.on("open", () => connectToHost(code));
  } else {
    connectToHost(code);
  }
}

function connectToHost(code) {
  guestConn = peer.connect(PEER_PREFIX + code, { reliable: true });
  guestConn.on("open", () => {
    clearTimeout(reconnectTimer);
    setConnStatus(true);
    guestConn.send({ t: "hello", name: myName() || "Player", playerId: myId });
  });
  guestConn.on("data", handleHostMessage);
  guestConn.on("close", () => {
    setConnStatus(false);
    if (!intentionalClose) scheduleReconnect(code);
  });
  guestConn.on("error", () => {
    setConnStatus(false);
    if (!intentionalClose) scheduleReconnect(code);
  });
}

function scheduleReconnect(code) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (guestConn && guestConn.open) return;
    joinGame(code);
  }, 3000);
}

function setConnStatus(ok) {
  $("#conn-status").classList.toggle("hidden", ok);
}

/* ----- messages from the host (guests; host loops back through here too) ----- */

function handleHostMessage(d) {
  if (!d || typeof d !== "object") return;
  switch (d.t) {
    case "joined":
      $("#join-status").textContent = "";
      if (d.restore) reconcileRestore(d.restore);
      break;
    case "game":
      applySnapshot(d);
      break;
    case "deal": {
      MY.rack.push(...d.letters);
      renderRack(true);
      if (d.reason === "start") {
        toast(`You drew ${d.letters.length} tiles — go!`);
      } else if (d.reason === "peel") {
        toast(`+1 tile: ${d.letters[0]}`);
      } else if (d.reason === "dump") {
        toast(`Dumped! You drew ${d.letters.join(", ")}`);
      }
      sendMyState();
      break;
    }
    case "reject":
      toast(d.msg);
      if (d.returnLetter) { MY.rack.push(d.returnLetter); renderRack(); sendMyState(); }
      if (!GAME) {
        // Rejected at the door (full / in progress) — stop the reconnect loop.
        $("#join-status").textContent = d.msg;
        intentionalClose = true;
        clearTimeout(reconnectTimer);
      }
      break;
    case "eliminated":
      clearMyTiles();
      break;
  }
}

/* ----- outbound state sync (guest -> host, or host ledger update) ----- */

function serializeMy() {
  const board = [...MY.board.entries()].map(([k, L]) => {
    const [r, c] = k.split(",").map(Number);
    return [r, c, L];
  });
  return { board, rack: [...MY.rack] };
}

const sendMyState = throttle(() => {
  const s = serializeMy();
  if (isHost) HOST.onState(myId, s.board, s.rack);
  else if (guestConn && guestConn.open) guestConn.send({ t: "state", ...s });
  updatePeelButton();
}, 120);

function requestPeel() {
  if (MY.rack.length > 0 || MY.board.size === 0) return;
  const s = serializeMy();
  if (isHost) { HOST.onState(myId, s.board, s.rack); HOST.onPeel(myId); }
  else if (guestConn && guestConn.open) guestConn.send({ t: "peel", ...s });
}

function requestDump(letter) {
  const s = serializeMy();
  if (isHost) { HOST.onState(myId, s.board, s.rack); HOST.onDump(myId, letter); }
  else if (guestConn && guestConn.open) guestConn.send({ t: "dump", letter, ...s });
}

// On rejoin the host hands back its copy of our tiles. If we still have local
// state (connection blip, no reload) keep our layout and only add letters the
// host dealt while we were away; if we lost everything (reload), adopt fully.
function reconcileRestore(restore) {
  if (MY.rack.length === 0 && MY.board.size === 0) {
    MY.board = new Map(restore.board.map(([r, c, L]) => [r + "," + c, L]));
    MY.rack = [...restore.rack];
  } else {
    const counts = {};
    for (const [, , L] of restore.board) counts[L] = (counts[L] || 0) + 1;
    for (const L of restore.rack) counts[L] = (counts[L] || 0) + 1;
    for (const L of MY.board.values()) counts[L] = (counts[L] || 0) - 1;
    for (const L of MY.rack) counts[L] = (counts[L] || 0) - 1;
    for (const [L, n] of Object.entries(counts))
      for (let i = 0; i < n; i++) MY.rack.push(L);
  }
  renderMyBoard();
  renderRack();
  sendMyState();
}

/* ================= snapshot -> UI ================= */

function applySnapshot(g) {
  GAME = g;
  if (g.ev && g.ev.n > lastEventSeq) {
    lastEventSeq = g.ev.n;
    toast(g.ev.text, g.ev.big);
  }
  if (g.phase === "lobby") {
    showScreen("lobby");
    renderLobby(g);
  } else {
    showScreen("game");
    renderGame(g);
  }
}

function showScreen(name) {
  for (const s of document.querySelectorAll(".screen"))
    s.classList.toggle("hidden", s.id !== "scr-" + name);
}

function renderLobby(g) {
  $("#lobby-code").textContent = g.code;
  const url = location.origin + location.pathname + "?g=" + g.code;
  $("#share-link").value = url;
  $("#lobby-count").textContent = `(${g.players.length}/${MAX_PLAYERS})`;
  const ul = $("#lobby-players");
  ul.innerHTML = "";
  for (const p of g.players) {
    const li = el("li", p.connected ? "" : "disconnected");
    li.append(el("span", "", p.name + (p.id === myId ? " (you)" : "")));
    const tags = [];
    if (p.id === g.hostId) tags.push("host");
    if (!p.connected) tags.push("disconnected");
    if (tags.length) li.append(el("span", "tag", tags.join(" · ")));
    ul.appendChild(li);
  }
  $("#btn-start").classList.toggle("hidden", !isHost);
  $("#lobby-wait").classList.toggle("hidden", isHost);
}

function renderGame(g) {
  ensureBoardBuilt();
  $("#pouch-count").textContent = g.bagCount;
  renderOpponents(g);
  updatePeelButton();

  const banner = $("#game-banner");
  if (g.phase === "over") {
    const w = g.players.find((p) => p.id === g.winner);
    banner.classList.remove("hidden", "rotten");
    $("#banner-text").textContent =
      g.winner === myId
        ? "🍎 You called APPLES! Let everyone inspect your board…"
        : `🍎 ${w ? w.name : "Someone"} called APPLES! Inspect their board!`;
    $("#btn-newgame").classList.toggle("hidden", !isHost);
    $("#btn-rotten").classList.toggle("hidden", !isHost);
  } else {
    banner.classList.add("hidden");
  }

  const me = g.players.find((p) => p.id === myId);
  $("#dump").classList.toggle("disabled", g.bagCount < 3 || g.phase !== "play" || (me && me.out));
  $("#btn-endgame").classList.toggle("hidden", !isHost || g.phase !== "play");
}

function updatePeelButton() {
  const btn = $("#btn-peel");
  if (!GAME || GAME.phase === "lobby") return;
  const me = GAME.players.find((p) => p.id === myId);
  const activeCount = GAME.players.filter((p) => !p.out).length;
  const endgame = GAME.bagCount < activeCount;
  btn.textContent = endgame ? "🍎 APPLES!" : "PEEL!";
  btn.classList.toggle("apples", endgame);
  const ready = GAME.phase === "play" && me && !me.out &&
    MY.rack.length === 0 && MY.board.size > 0;
  btn.disabled = !ready;
  btn.classList.toggle("ready", !!ready);
}

/* ----- opponents panel ----- */

function renderOpponents(g) {
  const wrap = $("#opponents");
  wrap.innerHTML = "";
  for (const p of g.players) {
    if (p.id === myId) continue;
    const box = el("div", "opp" +
      (g.winner === p.id ? " winner" : "") + (p.out ? " out" : ""));
    const head = el("div", "opp-head");
    head.append(el("span", "", p.name + (p.connected ? "" : " ⚠️")));
    head.append(el("span", "cnt",
      p.out ? "out 🤢" : `${p.board.length}▦ ${p.rackCount}✋`));
    box.appendChild(head);
    box.appendChild(miniBoard(p.board));
    wrap.appendChild(box);
  }
  if (!wrap.children.length)
    wrap.appendChild(el("div", "opp-empty-note", "No opponents yet — share the link!"));
}

function miniBoard(board) {
  if (!board.length) return el("div", "opp-empty-note", "empty board");
  let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
  for (const [r, c] of board) {
    if (r < minR) minR = r; if (r > maxR) maxR = r;
    if (c < minC) minC = c; if (c > maxC) maxC = c;
  }
  const rows = maxR - minR + 1, cols = maxC - minC + 1;
  const px = Math.max(7, Math.min(18, Math.floor(210 / Math.max(rows, cols))));
  const grid = el("div", "opp-board");
  grid.style.gridTemplateColumns = `repeat(${cols}, ${px}px)`;
  grid.style.gridAutoRows = px + "px";
  grid.style.fontSize = Math.max(5, px - 3) + "px";
  const map = new Map(board.map(([r, c, L]) => [r + "," + c, L]));
  for (let r = minR; r <= maxR; r++)
    for (let c = minC; c <= maxC; c++) {
      const L = map.get(r + "," + c);
      grid.appendChild(el("div", L ? "opp-cell" : "opp-cell empty", L || ""));
    }
  return grid;
}

/* ================= my board & rack ================= */

let boardBuilt = false;
const tileEls = new Map(); // "r,c" -> tile element on my board

function ensureBoardBuilt() {
  if (boardBuilt) return;
  boardBuilt = true;
  const board = $("#board");
  board.style.setProperty("--cols", BOARD_SIZE);
  const frag = document.createDocumentFragment();
  for (let r = 0; r < BOARD_SIZE; r++)
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = el("div", "cell");
      cell.dataset.r = r;
      cell.dataset.c = c;
      frag.appendChild(cell);
    }
  board.appendChild(frag);
  // Start looking at the middle of the board.
  requestAnimationFrame(() => {
    const wrap = $("#boardwrap");
    wrap.scrollLeft = (board.scrollWidth - wrap.clientWidth) / 2;
    wrap.scrollTop = (board.scrollHeight - wrap.clientHeight) / 2;
  });
}

function cellAt(r, c) {
  return $("#board").children[r * BOARD_SIZE + c];
}

function clearMyTiles() {
  MY.board.clear();
  MY.rack = [];
  for (const t of tileEls.values()) t.remove();
  tileEls.clear();
  selectedTile = null;
  renderRack();
  sendMyState();
}

function renderMyBoard() {
  ensureBoardBuilt();
  for (const t of tileEls.values()) t.remove();
  tileEls.clear();
  for (const [k, L] of MY.board) {
    const [r, c] = k.split(",").map(Number);
    addBoardTileEl(r, c, L);
  }
}

function addBoardTileEl(r, c, L, fresh) {
  const t = el("div", "tile" + (fresh ? " fresh" : ""), L);
  t.dataset.src = "board";
  t.dataset.r = r;
  t.dataset.c = c;
  cellAt(r, c).appendChild(t);
  tileEls.set(r + "," + c, t);
  return t;
}

function renderRack(fresh) {
  const rack = $("#rack");
  rack.innerHTML = "";
  MY.rack.forEach((L, i) => {
    const t = el("div", "tile" + (fresh && i >= MY.rack.length - 3 ? " fresh" : ""), L);
    t.dataset.src = "rack";
    t.dataset.idx = i;
    rack.appendChild(t);
  });
  updatePeelButton();
}

/* ----- tile moves (all mutate MY, then DOM, then sync) ----- */

function moveRackToBoard(idx, r, c) {
  const key = r + "," + c;
  const letter = MY.rack[idx];
  if (letter == null) return;
  const displaced = MY.board.get(key);
  MY.rack.splice(idx, 1);
  if (displaced != null) {
    MY.rack.push(displaced);
    tileEls.get(key).remove();
    tileEls.delete(key);
  }
  MY.board.set(key, letter);
  addBoardTileEl(r, c, letter);
  renderRack();
  sendMyState();
}

function moveBoardToBoard(r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return;
  const k1 = r1 + "," + c1, k2 = r2 + "," + c2;
  const a = MY.board.get(k1);
  if (a == null) return;
  const b = MY.board.get(k2);
  MY.board.delete(k1);
  tileEls.get(k1).remove();
  tileEls.delete(k1);
  if (b != null) { // swap
    tileEls.get(k2).remove();
    tileEls.delete(k2);
    MY.board.set(k1, b);
    addBoardTileEl(r1, c1, b);
  }
  MY.board.set(k2, a);
  addBoardTileEl(r2, c2, a);
  sendMyState();
}

function moveBoardToRack(r, c) {
  const key = r + "," + c;
  const letter = MY.board.get(key);
  if (letter == null) return;
  MY.board.delete(key);
  tileEls.get(key).remove();
  tileEls.delete(key);
  MY.rack.push(letter);
  renderRack();
  sendMyState();
}

function takeForDump(src) {
  // Remove the tile locally and hand its letter to the host; if the dump is
  // rejected the host sends the letter back and it rejoins the rack.
  let letter = null;
  if (src.type === "rack") {
    letter = MY.rack.splice(src.idx, 1)[0];
    renderRack();
  } else {
    const key = src.r + "," + src.c;
    letter = MY.board.get(key);
    MY.board.delete(key);
    tileEls.get(key).remove();
    tileEls.delete(key);
  }
  if (letter == null) return;
  sendMyState();
  requestDump(letter);
}

function canDump() {
  return GAME && GAME.phase === "play" && GAME.bagCount >= 3 &&
    !(GAME.players.find((p) => p.id === myId) || {}).out;
}

/* ================= drag & drop + click-to-move ================= */

function tileSource(t) {
  return t.dataset.src === "rack"
    ? { type: "rack", idx: +t.dataset.idx }
    : { type: "board", r: +t.dataset.r, c: +t.dataset.c };
}

function dropTargets(x, y) {
  const elem = document.elementFromPoint(x, y);
  if (!elem) return null;
  const cell = elem.closest("#board .cell");
  if (cell) return { type: "cell", r: +cell.dataset.r, c: +cell.dataset.c, elem: cell };
  if (elem.closest("#dump")) return { type: "dump", elem: $("#dump") };
  if (elem.closest("#game-footer")) return { type: "rack", elem: $("#rack") };
  return null;
}

function performDrop(src, target) {
  if (!target) return;
  if (target.type === "cell") {
    if (src.type === "rack") moveRackToBoard(src.idx, target.r, target.c);
    else moveBoardToBoard(src.r, src.c, target.r, target.c);
  } else if (target.type === "rack") {
    if (src.type === "board") moveBoardToRack(src.r, src.c);
  } else if (target.type === "dump") {
    if (canDump()) takeForDump(src);
    else toast(GAME && GAME.bagCount < 3 ? "Pouch too low to dump" : "Can't dump right now");
  }
}

function clearSelection() {
  document.querySelectorAll(".tile.selected").forEach((t) => t.classList.remove("selected"));
  selectedTile = null;
}

function setupDragAndDrop() {
  let drag = null; // {tile, src, ghost, moved, startX, startY}
  let hoverEl = null;

  document.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".tile");
    if (!t || t.classList.contains("ghost")) return;
    if (!t.closest("#rack") && !t.closest("#board")) return;
    e.preventDefault();
    drag = { tile: t, src: tileSource(t), moved: false, startX: e.clientX, startY: e.clientY };
  });

  document.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      drag.moved = true;
      drag.ghost = drag.tile.cloneNode(true);
      drag.ghost.classList.add("ghost");
      drag.ghost.classList.remove("selected");
      drag.ghost.style.width = drag.tile.offsetWidth + "px";
      drag.ghost.style.height = drag.tile.offsetHeight + "px";
      document.body.appendChild(drag.ghost);
      drag.tile.style.opacity = ".25";
      clearSelection();
    }
    drag.ghost.style.left = e.clientX + "px";
    drag.ghost.style.top = e.clientY + "px";
    const target = dropTargets(e.clientX, e.clientY);
    const newHover = target ? target.elem : null;
    if (newHover !== hoverEl) {
      if (hoverEl) hoverEl.classList.remove("drop-ok");
      hoverEl = newHover;
      if (hoverEl) hoverEl.classList.add("drop-ok");
    }
  });

  const finish = (e, cancelled) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (hoverEl) { hoverEl.classList.remove("drop-ok"); hoverEl = null; }
    if (d.ghost) d.ghost.remove();
    d.tile.style.opacity = "";
    if (cancelled) return;
    if (d.moved) {
      performDrop(d.src, dropTargets(e.clientX, e.clientY));
    } else {
      // A click: select / deselect for click-to-move.
      if (d.tile.classList.contains("selected")) clearSelection();
      else { clearSelection(); d.tile.classList.add("selected"); selectedTile = d.src; }
    }
  };
  document.addEventListener("pointerup", (e) => finish(e, false));
  document.addEventListener("pointercancel", (e) => finish(e, true));

  // Click-to-move: with a tile selected, click a destination.
  document.addEventListener("click", (e) => {
    if (!selectedTile) return;
    if (e.target.closest(".tile")) return; // handled by selection logic above
    const cell = e.target.closest("#board .cell");
    const src = selectedTile;
    if (cell) {
      clearSelection();
      performDrop(src, { type: "cell", r: +cell.dataset.r, c: +cell.dataset.c });
    } else if (e.target.closest("#dump")) {
      clearSelection();
      performDrop(src, { type: "dump" });
    } else if (e.target.closest("#rack")) {
      clearSelection();
      performDrop(src, { type: "rack" });
    }
  });
}

/* ================= wiring ================= */

function init() {
  $("#name-input").value = localStorage.getItem("ag-name") || "";
  $("#name-input").addEventListener("input", () =>
    localStorage.setItem("ag-name", myName()));

  const params = new URLSearchParams(location.search);
  const inviteCode = (params.get("g") || "").toUpperCase();
  if (inviteCode) {
    $("#landing-host").classList.add("hidden");
    $("#landing-join").classList.remove("hidden");
    $("#join-code-label").textContent = inviteCode;
  } else {
    const saved = localStorage.getItem("ag-host");
    if (saved) {
      try {
        const s = JSON.parse(saved);
        if (s.phase === "play") {
          const btn = $("#btn-resume");
          btn.classList.remove("hidden");
          btn.textContent = `Resume game ${s.code}`;
        }
      } catch (e) {}
    }
  }

  const needName = (statusSel) => {
    if (myName()) return true;
    $(statusSel).textContent = "Enter your name first!";
    $("#name-input").focus();
    return false;
  };

  $("#btn-host").addEventListener("click", () => {
    if (!needName("#host-status")) return;
    localStorage.removeItem("ag-host");
    startHosting(false);
  });
  $("#btn-resume").addEventListener("click", () => {
    if (!needName("#host-status")) return;
    startHosting(true);
  });
  $("#btn-join").addEventListener("click", () => {
    if (!needName("#join-status")) return;
    joinGame(inviteCode);
  });
  $("#btn-join-code").addEventListener("click", () => {
    if (!needName("#host-status")) return;
    const code = $("#code-input").value;
    if (code.trim()) {
      $("#landing-host").classList.add("hidden");
      $("#landing-join").classList.remove("hidden");
      $("#join-code-label").textContent = code.trim().toUpperCase();
      joinGame(code);
    }
  });

  $("#btn-copy").addEventListener("click", async () => {
    const input = $("#share-link");
    try { await navigator.clipboard.writeText(input.value); }
    catch (e) { input.select(); document.execCommand("copy"); }
    toast("Link copied — send it to your players!");
  });

  $("#btn-start").addEventListener("click", () => HOST.startGame());
  $("#btn-newgame").addEventListener("click", () => HOST.newGame());
  $("#btn-endgame").addEventListener("click", () => {
    if (confirm("End this round for everyone and go back to the lobby?"))
      HOST.newGame();
  });
  $("#btn-rotten").addEventListener("click", () => HOST.rottenApple());
  $("#btn-peel").addEventListener("click", requestPeel);
  $("#btn-shuffle").addEventListener("click", () => {
    shuffle(MY.rack);
    renderRack();
  });

  window.addEventListener("beforeunload", (e) => {
    if (isHost && HOST.phase === "play") {
      e.preventDefault();
      e.returnValue = "You're hosting the game — leaving pauses it for everyone (you can resume from the home page).";
    }
  });

  setupDragAndDrop();
}

init();
