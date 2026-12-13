(() => {
  "use strict";

  // =========================================================================
  // CONSTANTS & BOARD GEOMETRY (15x15 CLASSIC LUDO)
  // =========================================================================
  const COLORS = ["red", "green", "yellow", "blue"];
  const COLOR_LABELS = { red: "Red", green: "Green", yellow: "Yellow", blue: "Blue" };

  // Start index on the 52-cell outer loop for each color
  const START_TRACK_INDEX = {
    red: 0,
    green: 13,
    yellow: 26,
    blue: 39
  };

  // Safe squares on the 52-cell outer loop (Start cells + Star cells)
  const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
  const STAR_INDICES = new Set([8, 21, 34, 47]);

  // 52 outer track cells [row, col] in clockwise order starting at Red's start (6, 1)
  const MAIN_TRACK = [
    [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],       // 0..4   (Red exit arm)
    [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], // 5..10 (Up left of top arm)
    [0, 7], [0, 8],                               // 11..12 (Top turn)
    [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],       // 13..17 (Down right of top arm, 13 = Green start)
    [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14], // 18..23 (Right top of right arm)
    [7, 14], [8, 14],                             // 24..25 (Right turn)
    [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],   // 26..30 (Left bottom of right arm, 26 = Yellow start)
    [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], // 31..36 (Down right of bottom arm)
    [14, 7], [14, 6],                             // 37..38 (Bottom turn)
    [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],   // 39..43 (Up left of bottom arm, 39 = Blue start)
    [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0], // 44..49 (Left bottom of left arm)
    [7, 0], [6, 0]                                // 50..51 (Left turn)
  ];

  // 5-cell colored home stretch (progress 51..55)
  const HOME_STRETCH = {
    red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
    green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
    yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
    blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]]
  };

  // Exact percentage centers inside each 6x6 corner yard's 4 circular pads
  const BASE_PAD_COORDS = {
    red:    [[13.64, 13.64], [26.36, 13.64], [13.64, 26.36], [26.36, 26.36]],
    green:  [[73.64, 13.64], [86.36, 13.64], [73.64, 26.36], [86.36, 26.36]],
    yellow: [[73.64, 73.64], [86.36, 73.64], [73.64, 86.36], [86.36, 86.36]],
    blue:   [[13.64, 73.64], [26.36, 73.64], [13.64, 86.36], [26.36, 86.36]]
  };

  // Finished token positions inside the 3x3 center triangles (x%, y%)
  const FINISHED_COORDS = {
    red:    [[42.8, 46.5], [42.8, 53.5], [45.8, 48.8], [45.8, 51.2]],
    green:  [[46.5, 42.8], [53.5, 42.8], [48.8, 45.8], [51.2, 45.8]],
    yellow: [[57.2, 46.5], [57.2, 53.5], [54.2, 48.8], [54.2, 51.2]],
    blue:   [[46.5, 57.2], [53.5, 57.2], [48.8, 54.2], [51.2, 54.2]]
  };

  // 3D cube face rotations to show each number 1..6 facing front
  const DICE_ROTATIONS = {
    1: { x: 0, y: 0 },
    2: { x: 0, y: -90 },
    3: { x: -90, y: 0 },
    4: { x: 90, y: 0 },
    5: { x: 0, y: 90 },
    6: { x: 0, y: 180 }
  };

  // =========================================================================
  // SOUND ENGINE (PURE WEB AUDIO API - ZERO EXTERNAL FILES)
  // =========================================================================
  class SoundFX {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    tone(freq, duration = 0.08, type = "sine", gainVal = 0.12, delay = 0) {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    diceRoll() {
      for (let i = 0; i < 5; i++) {
        this.tone(240 + Math.random() * 260, 0.045, "triangle", 0.08, i * 0.065);
      }
    }

    hop(stepIndex = 0) {
      this.tone(420 + stepIndex * 32, 0.06, "sine", 0.11);
    }

    capture() {
      this.tone(360, 0.09, "sawtooth", 0.13, 0);
      this.tone(220, 0.16, "sawtooth", 0.14, 0.08);
    }

    homeReach() {
      this.tone(523.25, 0.1, "triangle", 0.14, 0);
      this.tone(659.25, 0.1, "triangle", 0.14, 0.09);
      this.tone(783.99, 0.18, "triangle", 0.16, 0.18);
    }

    winFanfare() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => this.tone(n, 0.22, "triangle", 0.16, idx * 0.12));
    }
  }

  const sfx = new SoundFX();

  // =========================================================================
  // ONLINE NETWORK CLIENT (WebSocket + Free PeerJS P2P + Multi-Tab Demo)
  // =========================================================================
  const PEER_PREFIX = "ludo-royale-room-";
  const ICE_CONFIG = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  };

  class LudoNetworkClient {
    constructor(onEvent) {
      this.onEvent = onEvent;
      this.ws = null;
      this.wsUrl = localStorage.getItem("ludo_ws_url") || "";
      this.firebaseDbUrl = (localStorage.getItem("ludo_firebase_url") || "").replace(/\/+$/, "");
      this.channel = typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("ludo_royale_online_v1")
        : null;
      this.clientId = "p_" + Math.random().toString(36).slice(2, 10);
      this.roomCode = null;
      this.isHost = false;

      // Firebase RTDB state
      this.fbApp = null;
      this.fbDb = null;
      this.fbRoomRef = null;
      this.fbActionsRef = null;
      this.fbMatchSeq = 0;

      // PeerJS state
      this.peer = null;
      this.hostRoom = null;
      this.hostConns = new Map();
      this.guestConn = null;

      if (this.channel) {
        this.channel.onmessage = (e) => this.handleDemoMessage(e.data);
      }
      window.addEventListener("storage", (e) => {
        if (e.key === "ludo_demo_bus" && e.newValue) {
          try {
            const msg = JSON.parse(e.newValue);
            if (msg.senderId !== this.clientId) {
              this.handleDemoMessage(msg);
            }
          } catch (_) {}
        }
      });
    }

    isFirebaseConfigured() {
      return Boolean(this.firebaseDbUrl && typeof window.firebase !== "undefined");
    }

    isLiveBackend() {
      return Boolean(this.wsUrl && this.wsUrl.trim().length > 0);
    }

    isPeerAvailable() {
      return typeof window.Peer === "function";
    }

    getTransportMode() {
      if (this.isFirebaseConfigured()) return "firebase";
      if (this.isLiveBackend()) return "ws";
      if (this.isPeerAvailable()) return "peerjs";
      return "demo";
    }

    setFirebaseUrl(url) {
      const clean = (url || "").trim().replace(/\/+$/, "");
      this.firebaseDbUrl = clean;
      if (clean) {
        localStorage.setItem("ludo_firebase_url", clean);
      } else {
        localStorage.removeItem("ludo_firebase_url");
      }
      this.cleanupFirebase();
      this.fbDb = null;
    }

    setBackendUrl(url) {
      this.wsUrl = (url || "").trim();
      if (this.wsUrl) {
        localStorage.setItem("ludo_ws_url", this.wsUrl);
      } else {
        localStorage.removeItem("ludo_ws_url");
      }
      this.disconnectWs();
      this.cleanupPeer();
    }

    cleanupFirebase() {
      if (this.fbActionsRef) {
        try { this.fbActionsRef.off(); } catch (_) {}
        this.fbActionsRef = null;
      }
      if (this.fbRoomRef) {
        try { this.fbRoomRef.off(); } catch (_) {}
        this.fbRoomRef = null;
      }
      this.fbMatchSeq = 0;
    }

    ensureFirebaseDb() {
      if (!this.firebaseDbUrl) throw new Error("Firebase URL is empty");
      if (typeof window.firebase === "undefined") {
        throw new Error("Firebase SDK failed to load. Check internet connection.");
      }
      if (this.fbDb) return this.fbDb;

      const appName = "ludo_rtdb_" + btoa(this.firebaseDbUrl).replace(/[^a-zA-Z0-9]/g, "").slice(0, 12);
      const existing = window.firebase.apps.find((a) => a.name === appName);
      this.fbApp = existing || window.firebase.initializeApp({ databaseURL: this.firebaseDbUrl }, appName);
      this.fbDb = this.fbApp.database();
      return this.fbDb;
    }

    attachFirebaseRoomListeners(code) {
      this.cleanupFirebase();
      const db = this.ensureFirebaseDb();
      this.fbRoomRef = db.ref(`ludo_rooms/${code}`);

      this.fbRoomRef.on("value", (snap) => {
        const room = snap.val();
        if (!room) return;
        room.seats = Array.isArray(room.seats) ? room.seats : Object.values(room.seats || {});
        this.isHost = room.hostId === this.clientId;

        if (!room.started) {
          this.onEvent({ type: "room_state", room });
          return;
        }

        if (room.started && room.matchSeq && room.matchSeq !== this.fbMatchSeq) {
          this.fbMatchSeq = room.matchSeq;
          if (this.fbActionsRef) {
            try { this.fbActionsRef.off(); } catch (_) {}
          }
          this.fbActionsRef = this.fbRoomRef.child("actions");
          this.fbActionsRef.on("child_added", (actSnap) => {
            const act = actSnap.val();
            if (!act || act.seq !== this.fbMatchSeq) return;
            if (act.playerId !== this.clientId) {
              this.onEvent(act);
            }
          });
          this.onEvent({ type: "game_started", room });
        }
      }, (err) => {
        this.onEvent({ type: "error", message: err.message || "Firebase permission/connection error" });
      });
    }

    async handleFirebaseCommand(type, payload) {
      const db = this.ensureFirebaseDb();

      if (type === "create_room") {
        const code = Math.random().toString(36).substring(2, 8).toUpperCase();
        const maxPlayers = payload.maxPlayers || 4;
        const activeColors = maxPlayers === 2 ? ["red", "yellow"] : COLORS.slice(0, maxPlayers);
        const room = {
          code,
          maxPlayers,
          hostId: this.clientId,
          started: false,
          matchSeq: 0,
          createdAt: Date.now(),
          seats: activeColors.map((color, idx) => ({
            color,
            playerId: idx === 0 ? this.clientId : null,
            name: idx === 0 ? payload.playerName : null,
            isBot: false
          }))
        };
        await db.ref(`ludo_rooms/${code}`).set(room);
        this.roomCode = code;
        this.isHost = true;
        this.attachFirebaseRoomListeners(code);
        return;
      }

      if (type === "join_room") {
        const code = (payload.code || "").trim().toUpperCase();
        const roomRef = db.ref(`ludo_rooms/${code}`);
        const snap = await roomRef.once("value");
        const room = snap.val();
        if (!room) {
          throw new Error(`Room "${code}" not found in Firebase.`);
        }
        if (room.started) {
          throw new Error("Match already started in this room.");
        }

        let claimed = false;
        await roomRef.child("seats").transaction((seats) => {
          if (!seats) return seats;
          const arr = Array.isArray(seats) ? seats : Object.values(seats);
          const already = arr.find((s) => s.playerId === this.clientId);
          if (already) {
            claimed = true;
            return arr;
          }
          const open = arr.find((s) => !s.playerId && !s.isBot);
          if (!open) return; // Abort transaction if full
          open.playerId = this.clientId;
          open.name = payload.playerName || "Guest";
          claimed = true;
          return arr;
        });

        if (!claimed) {
          throw new Error("Room is full.");
        }

        this.roomCode = code;
        this.isHost = room.hostId === this.clientId;
        this.attachFirebaseRoomListeners(code);
        return;
      }

      if (type === "fill_bots" && this.roomCode) {
        await db.ref(`ludo_rooms/${this.roomCode}/seats`).transaction((seats) => {
          if (!seats) return seats;
          const arr = Array.isArray(seats) ? seats : Object.values(seats);
          let botNum = 1;
          arr.forEach((s) => {
            if (!s.playerId && !s.isBot) {
              s.isBot = true;
              s.playerId = `bot_${s.color}`;
              s.name = `Bot ${botNum++}`;
            }
          });
          return arr;
        });
        return;
      }

      if (type === "start_game" && this.roomCode) {
        const roomRef = db.ref(`ludo_rooms/${this.roomCode}`);
        await roomRef.child("actions").remove();
        const seqSnap = await roomRef.child("matchSeq").once("value");
        const nextSeq = (seqSnap.val() || 0) + 1;
        await roomRef.update({ started: true, matchSeq: nextSeq });
        return;
      }

      if (type === "leave_room") {
        const code = this.roomCode;
        this.cleanupFirebase();
        this.roomCode = null;
        this.isHost = false;
        if (code) {
          const roomRef = db.ref(`ludo_rooms/${code}`);
          await roomRef.child("seats").transaction((seats) => {
            if (!seats) return seats;
            const arr = Array.isArray(seats) ? seats : Object.values(seats);
            arr.forEach((s) => {
              if (s.playerId === this.clientId) {
                s.playerId = null;
                s.name = null;
              }
            });
            return arr;
          });
        }
        return;
      }

      if ((type === "roll_dice" || type === "move_token" || type === "chat") && this.roomCode) {
        await db.ref(`ludo_rooms/${this.roomCode}/actions`).push({
          seq: this.fbMatchSeq,
          type,
          playerId: this.clientId,
          payload
        });
      }
    }

    disconnectWs() {
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
    }

    cleanupPeer() {
      this.hostConns.forEach((c) => { try { c.close(); } catch (_) {} });
      this.hostConns.clear();
      if (this.guestConn) {
        try { this.guestConn.close(); } catch (_) {}
        this.guestConn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }
      this.hostRoom = null;
    }

    connectWs() {
      return new Promise((resolve, reject) => {
        if (!this.isLiveBackend()) return resolve(false);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) return resolve(true);

        this.disconnectWs();
        const socket = new WebSocket(this.wsUrl);
        this.ws = socket;

        const timer = setTimeout(() => {
          reject(new Error("WebSocket connection timed out"));
        }, 5000);

        socket.onopen = () => {
          clearTimeout(timer);
          resolve(true);
        };
        socket.onerror = () => {
          clearTimeout(timer);
          reject(new Error("Could not connect to WebSocket server"));
        };
        socket.onclose = () => {
          this.onEvent({ type: "ws_closed" });
        };
        socket.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            this.onEvent(data);
          } catch (_) {}
        };
      });
    }

    broadcastFromHost(msg) {
      this.hostConns.forEach((conn) => {
        if (conn.open) {
          try { conn.send(msg); } catch (_) {}
        }
      });
    }

    handleHostIncoming(conn, msg) {
      if (!this.hostRoom || !msg || !msg.type) return;

      if (msg.type === "join_room") {
        if (this.hostRoom.started) {
          conn.send({ type: "error", message: "Match already started in this room." });
          return;
        }
        const existing = this.hostRoom.seats.find((s) => s.playerId === msg.playerId);
        if (!existing) {
          const openSeat = this.hostRoom.seats.find((s) => !s.playerId && !s.isBot);
          if (!openSeat) {
            conn.send({ type: "error", message: "Room is full." });
            return;
          }
          openSeat.playerId = msg.playerId;
          openSeat.name = (msg.payload && msg.payload.playerName) || "Guest";
        }
        conn._playerId = msg.playerId;
        this.hostConns.set(msg.playerId, conn);
        const stateMsg = { type: "room_state", room: this.hostRoom };
        this.onEvent(stateMsg);
        this.broadcastFromHost(stateMsg);
        return;
      }

      if (msg.type === "leave_room") {
        this.removeGuestFromHost(msg.playerId);
        return;
      }

      if (msg.type === "roll_dice" || msg.type === "move_token" || msg.type === "chat") {
        this.broadcastFromHost(msg);
        this.onEvent(msg);
      }
    }

    removeGuestFromHost(playerId) {
      if (!this.hostRoom || !playerId) return;
      this.hostRoom.seats.forEach((s) => {
        if (s.playerId === playerId) {
          s.playerId = null;
          s.name = null;
        }
      });
      this.hostConns.delete(playerId);
      const stateMsg = { type: "room_state", room: this.hostRoom };
      this.onEvent(stateMsg);
      this.broadcastFromHost(stateMsg);
    }

    async handlePeerCommand(type, payload) {
      if (type === "create_room") {
        this.cleanupPeer();
        const code = Math.random().toString(36).substring(2, 8).toUpperCase();
        const maxPlayers = payload.maxPlayers || 4;
        const activeColors = maxPlayers === 2 ? ["red", "yellow"] : COLORS.slice(0, maxPlayers);

        return new Promise((resolve, reject) => {
          const peer = new window.Peer(PEER_PREFIX + code, { config: ICE_CONFIG });
          this.peer = peer;

          const timer = setTimeout(() => {
            reject(new Error("Could not reach free PeerJS signaling server."));
          }, 8000);

          peer.on("open", () => {
            clearTimeout(timer);
            this.roomCode = code;
            this.isHost = true;
            this.hostRoom = {
              code,
              maxPlayers,
              hostId: this.clientId,
              started: false,
              seats: activeColors.map((color, idx) => ({
                color,
                playerId: idx === 0 ? this.clientId : null,
                name: idx === 0 ? payload.playerName : null,
                isBot: false
              }))
            };
            this.onEvent({ type: "room_state", room: this.hostRoom });
            resolve();
          });

          peer.on("connection", (conn) => {
            conn.on("data", (data) => this.handleHostIncoming(conn, data));
            conn.on("close", () => {
              if (conn._playerId) this.removeGuestFromHost(conn._playerId);
            });
          });

          peer.on("error", (err) => {
            clearTimeout(timer);
            this.onEvent({ type: "error", message: err.message || "PeerJS host error" });
            reject(err);
          });
        });
      }

      if (type === "join_room") {
        this.cleanupPeer();
        const code = (payload.code || "").trim().toUpperCase();
        return new Promise((resolve, reject) => {
          const peer = new window.Peer({ config: ICE_CONFIG });
          this.peer = peer;

          const timer = setTimeout(() => {
            reject(new Error("Connection timed out. Check room code or network."));
          }, 9000);

          peer.on("open", () => {
            const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
            this.guestConn = conn;

            conn.on("open", () => {
              clearTimeout(timer);
              this.roomCode = code;
              this.isHost = false;
              conn.send({
                type: "join_room",
                playerId: this.clientId,
                payload: { playerName: payload.playerName || "Guest" }
              });
              resolve();
            });

            conn.on("data", (msg) => this.onEvent(msg));
            conn.on("close", () => {
              if (this.roomCode) {
                this.onEvent({ type: "error", message: "Host closed the room." });
              }
            });
          });

          peer.on("error", (err) => {
            clearTimeout(timer);
            const msg = err.type === "peer-unavailable"
              ? `Room "${code}" not found or host offline.`
              : (err.message || "Could not join room.");
            this.onEvent({ type: "error", message: msg });
            reject(new Error(msg));
          });
        });
      }

      if (type === "fill_bots" && this.isHost && this.hostRoom) {
        let botNum = 1;
        this.hostRoom.seats.forEach((s) => {
          if (!s.playerId && !s.isBot) {
            s.isBot = true;
            s.playerId = `bot_${s.color}`;
            s.name = `Bot ${botNum++}`;
          }
        });
        const stateMsg = { type: "room_state", room: this.hostRoom };
        this.onEvent(stateMsg);
        this.broadcastFromHost(stateMsg);
        return;
      }

      if (type === "start_game" && this.isHost && this.hostRoom) {
        this.hostRoom.started = true;
        const startMsg = { type: "game_started", room: this.hostRoom };
        this.onEvent(startMsg);
        this.broadcastFromHost(startMsg);
        return;
      }

      if (type === "leave_room") {
        if (!this.isHost && this.guestConn && this.guestConn.open) {
          this.guestConn.send({ type: "leave_room", playerId: this.clientId });
        }
        this.cleanupPeer();
        this.roomCode = null;
        this.isHost = false;
        return;
      }

      if (type === "roll_dice" || type === "move_token" || type === "chat") {
        const packet = { type, roomCode: this.roomCode, playerId: this.clientId, payload };
        if (this.isHost) {
          this.broadcastFromHost(packet);
        } else if (this.guestConn && this.guestConn.open) {
          this.guestConn.send(packet);
        }
      }
    }

    // Dual-emit for Demo Mode across tabs (BroadcastChannel + localStorage fallback)
    emitDemo(msg) {
      const payload = { ...msg, senderId: this.clientId, ts: Date.now() };
      if (this.channel) {
        this.channel.postMessage(payload);
      }
      try {
        localStorage.setItem("ludo_demo_bus", JSON.stringify(payload));
      } catch (_) {}
    }

    getDemoRooms() {
      try {
        return JSON.parse(localStorage.getItem("ludo_demo_rooms") || "{}");
      } catch (_) {
        return {};
      }
    }

    saveDemoRoom(room) {
      const rooms = this.getDemoRooms();
      rooms[room.code] = room;
      localStorage.setItem("ludo_demo_rooms", JSON.stringify(rooms));
    }

    deleteDemoRoom(code) {
      const rooms = this.getDemoRooms();
      delete rooms[code];
      localStorage.setItem("ludo_demo_rooms", JSON.stringify(rooms));
    }

    async send(type, payload = {}) {
      const mode = this.getTransportMode();
      if (mode === "firebase") {
        await this.handleFirebaseCommand(type, payload);
        return;
      }

      if (mode === "ws") {
        await this.connectWs();
        this.ws.send(JSON.stringify({
          type,
          roomCode: this.roomCode,
          playerId: this.clientId,
          payload
        }));
        return;
      }

      if (mode === "peerjs") {
        await this.handlePeerCommand(type, payload);
        return;
      }

      // Fallback: Built-in Multi-Tab Demo Mode handler
      this.handleDemoCommand(type, payload);
    }

    handleDemoCommand(type, payload) {
      const rooms = this.getDemoRooms();
      if (type === "create_room") {
        const code = Math.random().toString(36).substring(2, 8).toUpperCase();
        const maxPlayers = payload.maxPlayers || 4;
        const activeColors = maxPlayers === 2 ? ["red", "yellow"] : COLORS.slice(0, maxPlayers);
        const room = {
          code,
          maxPlayers,
          hostId: this.clientId,
          started: false,
          seats: activeColors.map((color, idx) => ({
            color,
            playerId: idx === 0 ? this.clientId : null,
            name: idx === 0 ? payload.playerName : null,
            isBot: false
          }))
        };
        this.roomCode = code;
        this.isHost = true;
        this.saveDemoRoom(room);
        this.onEvent({ type: "room_state", room });
        return;
      }

      if (type === "join_room") {
        const code = (payload.code || "").trim().toUpperCase();
        const room = rooms[code];
        if (!room) {
          this.onEvent({ type: "error", message: `Room "${code}" not found.` });
          return;
        }
        if (room.started) {
          this.onEvent({ type: "error", message: "Match already started in this room." });
          return;
        }
        const existing = room.seats.find((s) => s.playerId === this.clientId);
        if (!existing) {
          const openSeat = room.seats.find((s) => !s.playerId && !s.isBot);
          if (!openSeat) {
            this.onEvent({ type: "error", message: "Room is full." });
            return;
          }
          openSeat.playerId = this.clientId;
          openSeat.name = payload.playerName || "Guest";
        }
        this.roomCode = code;
        this.isHost = room.hostId === this.clientId;
        this.saveDemoRoom(room);
        this.onEvent({ type: "room_state", room });
        this.emitDemo({ type: "room_state", roomCode: code, room });
        return;
      }

      if (type === "fill_bots") {
        const room = rooms[this.roomCode];
        if (!room) return;
        let botNum = 1;
        room.seats.forEach((s) => {
          if (!s.playerId && !s.isBot) {
            s.isBot = true;
            s.playerId = `bot_${s.color}`;
            s.name = `Bot ${botNum++}`;
          }
        });
        this.saveDemoRoom(room);
        this.onEvent({ type: "room_state", room });
        this.emitDemo({ type: "room_state", roomCode: this.roomCode, room });
        return;
      }

      if (type === "leave_room") {
        const room = rooms[this.roomCode];
        if (room) {
          room.seats.forEach((s) => {
            if (s.playerId === this.clientId) {
              s.playerId = null;
              s.name = null;
            }
          });
          const anyHuman = room.seats.some((s) => s.playerId && !s.isBot);
          if (!anyHuman) {
            this.deleteDemoRoom(room.code);
          } else {
            if (room.hostId === this.clientId) {
              const nextHost = room.seats.find((s) => s.playerId && !s.isBot);
              if (nextHost) room.hostId = nextHost.playerId;
            }
            this.saveDemoRoom(room);
            this.emitDemo({ type: "room_state", roomCode: room.code, room });
          }
        }
        this.roomCode = null;
        this.isHost = false;
        return;
      }

      if (type === "start_game") {
        const room = rooms[this.roomCode];
        if (!room) return;
        room.started = true;
        this.saveDemoRoom(room);
        this.onEvent({ type: "game_started", room });
        this.emitDemo({ type: "game_started", roomCode: this.roomCode, room });
        return;
      }

      if (type === "roll_dice" || type === "move_token" || type === "chat") {
        this.emitDemo({
          type,
          roomCode: this.roomCode,
          playerId: this.clientId,
          payload
        });
      }
    }

    handleDemoMessage(msg) {
      if (!this.roomCode || msg.roomCode !== this.roomCode) return;
      if (msg.type === "room_state" && msg.room) {
        this.isHost = msg.room.hostId === this.clientId;
      }
      this.onEvent(msg);
    }
  }

  // =========================================================================
  // APPLICATION STATE
  // =========================================================================
  const appState = {
    selectedMode: null, // "computer" | "local" | "online"
    offlineCount: 4,
    onlineCount: 4,
    aiDifficulty: "smart",
    slotConfigs: {
      red: { name: "Player 1", type: "human" },
      green: { name: "Bot Alpha", type: "ai" },
      yellow: { name: "Bot Beta", type: "ai" },
      blue: { name: "Bot Gamma", type: "ai" }
    },
    currentRoom: null,
    match: null
  };

  let aiTimeoutId = null;
  let toastTimeoutId = null;

  // =========================================================================
  // DOM REFERENCES
  // =========================================================================
  const el = {
    lobbyView: document.getElementById("lobbyView"),
    gameView: document.getElementById("gameView"),
    setupPanel: document.getElementById("setupPanel"),
    offlineSetup: document.getElementById("offlineSetup"),
    onlineSetup: document.getElementById("onlineSetup"),
    offlineKicker: document.getElementById("offlineKicker"),
    offlineTitle: document.getElementById("offlineTitle"),
    aiDifficultyBlock: document.getElementById("aiDifficultyBlock"),
    playerSlots: document.getElementById("playerSlots"),
    ruleThreeSixes: document.getElementById("ruleThreeSixes"),
    ruleAutoSingle: document.getElementById("ruleAutoSingle"),
    modeSubtitle: document.getElementById("modeSubtitle"),
    backToLobbyBtn: document.getElementById("backToLobbyBtn"),
    soundToggleBtn: document.getElementById("soundToggleBtn"),
    soundIcon: document.getElementById("soundIcon"),
    backendInfoBtn: document.getElementById("backendInfoBtn"),
    toast: document.getElementById("toast"),

    // Online Lobby
    connStatusDot: document.getElementById("connStatusDot"),
    connStatusTitle: document.getElementById("connStatusTitle"),
    connStatusDesc: document.getElementById("connStatusDesc"),
    onlineAuthForm: document.getElementById("onlineAuthForm"),
    onlinePlayerName: document.getElementById("onlinePlayerName"),
    joinRoomCodeInput: document.getElementById("joinRoomCodeInput"),
    waitingRoom: document.getElementById("waitingRoom"),
    displayRoomCode: document.getElementById("displayRoomCode"),
    waitingPlayersList: document.getElementById("waitingPlayersList"),
    waitingHint: document.getElementById("waitingHint"),
    fillBotsBtn: document.getElementById("fillBotsBtn"),
    startOnlineMatchBtn: document.getElementById("startOnlineMatchBtn"),

    // Gameplay
    boardCellsLayer: document.getElementById("boardCellsLayer"),
    tokensLayer: document.getElementById("tokensLayer"),
    hudPlayersGrid: document.getElementById("hudPlayersGrid"),
    turnBadge: document.getElementById("turnBadge"),
    turnPrompt: document.getElementById("turnPrompt"),
    rollDiceBtn: document.getElementById("rollDiceBtn"),
    rollActionBtn: document.getElementById("rollActionBtn"),
    diceCube: document.getElementById("diceCube"),
    rollNumberDisplay: document.getElementById("rollNumberDisplay"),
    matchLog: document.getElementById("matchLog"),
    chatForm: document.getElementById("chatForm"),
    chatInput: document.getElementById("chatInput"),
    restartMatchBtn: document.getElementById("restartMatchBtn"),

    // Modals
    victoryModal: document.getElementById("victoryModal"),
    winnerHeading: document.getElementById("winnerHeading"),
    winnerSubtext: document.getElementById("winnerSubtext"),
    rankingsList: document.getElementById("rankingsList"),
    playAgainBtn: document.getElementById("playAgainBtn"),
    victoryLobbyBtn: document.getElementById("victoryLobbyBtn"),
    rulesModal: document.getElementById("rulesModal"),
    backendModal: document.getElementById("backendModal"),
    firebaseUrlInput: document.getElementById("firebaseUrlInput"),
    wsUrlInput: document.getElementById("wsUrlInput"),
    confettiCanvas: document.getElementById("confettiCanvas")
  };

  // =========================================================================
  // NETWORK EVENT HANDLER
  // =========================================================================
  const net = new LudoNetworkClient((msg) => {
    if (msg.type === "error") {
      showToast(msg.message || "Network error");
      return;
    }

    if (msg.type === "room_state") {
      if (msg.room) {
        net.roomCode = msg.room.code;
        net.isHost = msg.room.hostId === net.clientId;
      }
      appState.currentRoom = msg.room;
      renderWaitingRoom();
      return;
    }

    if (msg.type === "game_started") {
      appState.currentRoom = msg.room;
      startOnlineMatchFromRoom(msg.room);
      return;
    }

    if (msg.type === "roll_dice" && appState.match && appState.match.isOnline) {
      if (msg.playerId !== net.clientId) {
        executeDiceRoll(msg.payload.value, false);
      }
      return;
    }

    if (msg.type === "move_token" && appState.match && appState.match.isOnline) {
      if (msg.playerId !== net.clientId) {
        executeTokenMove(msg.payload.color, msg.payload.tokenIndex, false);
      }
      return;
    }

    if (msg.type === "chat" && appState.match) {
      addLog(`💬 ${msg.payload.sender}: ${msg.payload.text}`, true);
      return;
    }

    if (msg.type === "ws_closed" && appState.match && appState.match.isOnline) {
      showToast("Disconnected from server");
    }
  });

  // =========================================================================
  // UTILITIES & UI HELPERS
  // =========================================================================
  function showToast(text) {
    el.toast.textContent = text;
    el.toast.classList.add("show");
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => el.toast.classList.remove("show"), 2600);
  }

  function addLog(message, highlight = false) {
    const li = document.createElement("li");
    li.textContent = message;
    if (highlight) li.classList.add("highlight");
    el.matchLog.prepend(li);
    while (el.matchLog.children.length > 40) {
      el.matchLog.removeChild(el.matchLog.lastChild);
    }
  }

  function updateBackendBanner() {
    const mode = net.getTransportMode();
    el.connStatusDot.className = "status-dot " + (mode === "demo" ? "demo" : "live");
    if (mode === "firebase") {
      el.connStatusTitle.textContent = "Firebase Realtime DB Connected";
      el.connStatusDesc.textContent = `Live Cloud Sync: ${net.firebaseDbUrl}`;
    } else if (mode === "ws") {
      el.connStatusTitle.textContent = "Custom WebSocket Server Active";
      el.connStatusDesc.textContent = `Server: ${net.wsUrl}`;
    } else if (mode === "peerjs") {
      el.connStatusTitle.textContent = "Free P2P Online Mode (PeerJS)";
      el.connStatusDesc.textContent = "Play free across devices, or connect Firebase RTDB in Backend Settings for mobile 4G/5G.";
    } else {
      el.connStatusTitle.textContent = "Multi-Tab Demo Mode (Offline Fallback)";
      el.connStatusDesc.textContent = "Test across 2 browser tabs or configure Firebase / WebSocket.";
    }
    el.firebaseUrlInput.value = net.firebaseDbUrl;
    el.wsUrlInput.value = net.wsUrl;
  }

  function getActiveColorsForCount(count) {
    if (count === 2) return ["red", "yellow"];
    if (count === 3) return ["red", "green", "yellow"];
    return ["red", "green", "yellow", "blue"];
  }

  // =========================================================================
  // LOBBY & SETUP RENDERING
  // =========================================================================
  function openModeSetup(mode) {
    appState.selectedMode = mode;
    document.querySelectorAll(".mode-card").forEach((c) => {
      c.classList.toggle("active-mode", c.dataset.selectMode === mode);
    });

    el.setupPanel.classList.remove("hidden");
    el.lobbyView.classList.remove("centered");

    if (mode === "online") {
      el.offlineSetup.classList.add("hidden");
      el.onlineSetup.classList.remove("hidden");
      updateBackendBanner();
      return;
    }

    el.onlineSetup.classList.add("hidden");
    el.offlineSetup.classList.remove("hidden");

    if (mode === "computer") {
      el.offlineKicker.textContent = "VS COMPUTER";
      el.offlineTitle.textContent = "Human vs AI Match";
      el.aiDifficultyBlock.classList.remove("hidden");
      appState.slotConfigs = {
        red: { name: "You", type: "human" },
        green: { name: "Robo Green", type: "ai" },
        yellow: { name: "Robo Yellow", type: "ai" },
        blue: { name: "Robo Blue", type: "ai" }
      };
    } else {
      el.offlineKicker.textContent = "PASS & PLAY";
      el.offlineTitle.textContent = "Local Multiplayer";
      el.aiDifficultyBlock.classList.remove("hidden");
      appState.slotConfigs = {
        red: { name: "Player 1", type: "human" },
        green: { name: "Player 2", type: "human" },
        yellow: { name: "Player 3", type: "human" },
        blue: { name: "Player 4", type: "human" }
      };
    }

    renderPlayerSlots();
  }

  function renderPlayerSlots() {
    const activeColors = getActiveColorsForCount(appState.offlineCount);
    el.playerSlots.innerHTML = "";

    COLORS.forEach((color) => {
      const enabled = activeColors.includes(color);
      const cfg = appState.slotConfigs[color];
      const card = document.createElement("div");
      card.className = "slot-card" + (enabled ? "" : " disabled");

      card.innerHTML = `
        <div class="slot-top">
          <span class="slot-color-tag">
            <span class="swatch ${color}"></span>
            ${COLOR_LABELS[color]}
          </span>
          <select class="slot-type-select" data-slot-type="${color}" ${enabled ? "" : "disabled"}>
            <option value="human" ${cfg.type === "human" ? "selected" : ""}>👤 Human</option>
            <option value="ai" ${cfg.type === "ai" ? "selected" : ""}>🤖 AI</option>
          </select>
        </div>
        <input type="text" class="text-input" data-slot-name="${color}" maxlength="14"
          value="${cfg.name}" ${enabled ? "" : "disabled"} />
      `;

      el.playerSlots.appendChild(card);
    });

    el.playerSlots.querySelectorAll("[data-slot-type]").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        appState.slotConfigs[sel.dataset.slotType].type = e.target.value;
      });
    });

    el.playerSlots.querySelectorAll("[data-slot-name]").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        appState.slotConfigs[inp.dataset.slotName].name = e.target.value;
      });
    });
  }

  function renderWaitingRoom() {
    const room = appState.currentRoom;
    if (!room) {
      el.onlineAuthForm.classList.remove("hidden");
      el.waitingRoom.classList.add("hidden");
      return;
    }

    el.onlineAuthForm.classList.add("hidden");
    el.waitingRoom.classList.remove("hidden");
    el.displayRoomCode.textContent = room.code;

    el.waitingPlayersList.innerHTML = "";
    room.seats.forEach((seat) => {
      const row = document.createElement("div");
      row.className = "waiting-seat";
      const occupied = Boolean(seat.playerId);
      const isMe = seat.playerId === net.clientId;
      const statusText = seat.isBot
        ? "🤖 AI Bot"
        : occupied
          ? (isMe ? "You (Joined)" : "🌐 Online")
          : "Waiting...";

      row.innerHTML = `
        <div class="waiting-seat-left">
          <span class="swatch ${seat.color}"></span>
          <span>${seat.name || `${COLOR_LABELS[seat.color]} Seat`}</span>
        </div>
        <span class="seat-badge">${statusText}</span>
      `;
      el.waitingPlayersList.appendChild(row);
    });

    const filledCount = room.seats.filter((s) => s.playerId || s.isBot).length;
    el.fillBotsBtn.disabled = !net.isHost || filledCount === room.seats.length;
    el.startOnlineMatchBtn.disabled = !net.isHost || filledCount < 2;
    el.waitingHint.textContent = net.isHost
      ? "Share the code with friends (or open another tab) and click Start when ready."
      : "Waiting for host to start the online match...";
  }

  // =========================================================================
  // STATIC 15x15 BOARD RENDERING
  // =========================================================================
  function buildLudoBoard() {
    el.boardCellsLayer.innerHTML = "";

    // Helper lookup for track cell coordinates -> track index
    const trackCoordMap = new Map();
    MAIN_TRACK.forEach(([r, c], idx) => {
      trackCoordMap.set(`${r},${c}`, idx);
    });

    const homeStretchMap = new Map();
    Object.entries(HOME_STRETCH).forEach(([color, cells]) => {
      cells.forEach(([r, c]) => homeStretchMap.set(`${r},${c}`, color));
    });

    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        const cell = document.createElement("div");
        cell.className = "board-cell";
        const key = `${r},${c}`;

        if (trackCoordMap.has(key)) {
          const idx = trackCoordMap.get(key);
          cell.classList.add("track");
          if (idx === START_TRACK_INDEX.red) cell.classList.add("red-cell", "start-cell");
          else if (idx === START_TRACK_INDEX.green) cell.classList.add("green-cell", "start-cell");
          else if (idx === START_TRACK_INDEX.yellow) cell.classList.add("yellow-cell", "start-cell");
          else if (idx === START_TRACK_INDEX.blue) cell.classList.add("blue-cell", "start-cell");
          else if (STAR_INDICES.has(idx)) cell.classList.add("star-safe");
        } else if (homeStretchMap.has(key)) {
          const color = homeStretchMap.get(key);
          cell.classList.add(`${color}-cell`);
        }

        el.boardCellsLayer.appendChild(cell);
      }
    }

    // Add 4 Home Yards & Center 3x3 Home Goal
    const board = document.getElementById("ludoBoard");
    board.querySelectorAll(".home-yard, .center-home").forEach((n) => n.remove());

    COLORS.forEach((color) => {
      const yard = document.createElement("div");
      yard.className = `home-yard ${color}`;
      yard.innerHTML = `
        <div class="yard-inner">
          <div class="yard-pad"></div>
          <div class="yard-pad"></div>
          <div class="yard-pad"></div>
          <div class="yard-pad"></div>
        </div>
      `;
      board.appendChild(yard);
    });

    const center = document.createElement("div");
    center.className = "center-home";
    board.appendChild(center);
  }

  // =========================================================================
  // GAME ENGINE CORE
  // =========================================================================
  function createMatch({ players, isOnline, aiDifficulty, ruleThreeSixes, ruleAutoSingle, subtitle }) {
    clearTimeout(aiTimeoutId);
    el.victoryModal.classList.add("hidden");
    el.lobbyView.classList.add("hidden");
    el.gameView.classList.remove("hidden");
    el.backToLobbyBtn.classList.remove("hidden");
    el.modeSubtitle.textContent = subtitle;
    el.matchLog.innerHTML = "";
    el.chatForm.classList.toggle("hidden", !isOnline);
    el.restartMatchBtn.classList.toggle("hidden", isOnline);

    appState.match = {
      players, // [{ color, name, type: "human"|"ai"|"remote", id, tokens: [-1,-1,-1,-1], finishedOrder: null }]
      isOnline,
      aiDifficulty,
      ruleThreeSixes,
      ruleAutoSingle,
      turnIndex: 0,
      phase: "ROLL", // "ROLL" | "MOVE" | "ANIMATING" | "OVER"
      diceValue: null,
      consecutiveSixes: 0,
      winners: [],
      tokenEls: {} // `${color}_${idx}` -> HTMLElement
    };

    buildLudoBoard();
    createTokenElements();
    renderHudPlayers();
    renderAllTokens();
    updateTurnUI();
    addLog("Match started! Roll the dice to begin.", true);
    maybeScheduleAI();
  }

  function startOfflineMatch() {
    const activeColors = getActiveColorsForCount(appState.offlineCount);
    const players = activeColors.map((color) => {
      const cfg = appState.slotConfigs[color];
      return {
        id: `local_${color}`,
        color,
        name: (cfg.name || COLOR_LABELS[color]).trim(),
        type: cfg.type,
        tokens: [-1, -1, -1, -1],
        finishedOrder: null
      };
    });

    createMatch({
      players,
      isOnline: false,
      aiDifficulty: appState.aiDifficulty,
      ruleThreeSixes: el.ruleThreeSixes.checked,
      ruleAutoSingle: el.ruleAutoSingle.checked,
      subtitle: appState.selectedMode === "computer" ? "VS Computer Mode" : "Local Pass & Play"
    });
  }

  function startOnlineMatchFromRoom(room) {
    const players = room.seats
      .filter((s) => s.playerId || s.isBot)
      .map((s) => ({
        id: s.playerId,
        color: s.color,
        name: s.name || COLOR_LABELS[s.color],
        type: s.isBot ? "ai" : (s.playerId === net.clientId ? "human" : "remote"),
        tokens: [-1, -1, -1, -1],
        finishedOrder: null
      }));

    createMatch({
      players,
      isOnline: true,
      aiDifficulty: "smart",
      ruleThreeSixes: true,
      ruleAutoSingle: true,
      subtitle: `Online Room • ${room.code}`
    });
  }

  function createTokenElements() {
    el.tokensLayer.innerHTML = "";
    const m = appState.match;
    m.players.forEach((player) => {
      player.tokens.forEach((_, tokenIndex) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ludo-token ${player.color}`;
        btn.setAttribute("aria-label", `${player.name} token ${tokenIndex + 1}`);
        btn.addEventListener("click", () => handleTokenClick(player.color, tokenIndex));
        el.tokensLayer.appendChild(btn);
        m.tokenEls[`${player.color}_${tokenIndex}`] = btn;
      });
    });
  }

  function getGlobalTrackIndex(color, progress) {
    if (progress < 0 || progress > 50) return null;
    return (START_TRACK_INDEX[color] + progress) % 52;
  }

  function getBoardGridCoord(color, progress) {
    if (progress >= 0 && progress <= 50) {
      return MAIN_TRACK[getGlobalTrackIndex(color, progress)];
    }
    if (progress >= 51 && progress <= 55) {
      return HOME_STRETCH[color][progress - 51];
    }
    return null;
  }

  function getTokenPercentPos(color, tokenIndex, progress) {
    if (progress === -1) {
      const [x, y] = BASE_PAD_COORDS[color][tokenIndex];
      return { x, y, key: `base_${color}_${tokenIndex}`, finished: false };
    }
    if (progress === 56) {
      const [x, y] = FINISHED_COORDS[color][tokenIndex];
      return { x, y, key: `home_${color}_${tokenIndex}`, finished: true };
    }
    const [r, c] = getBoardGridCoord(color, progress);
    const cellSize = 100 / 15;
    return {
      x: (c + 0.5) * cellSize,
      y: (r + 0.5) * cellSize,
      key: `cell_${r}_${c}`,
      finished: false
    };
  }

  function renderAllTokens() {
    const m = appState.match;
    if (!m) return;

    const currentPlayer = m.players[m.turnIndex];
    const legalMoves = m.phase === "MOVE" ? getLegalTokenIndices(currentPlayer, m.diceValue) : [];

    // Group tokens sharing the same board cell for clean visual stacking
    const cellGroups = new Map();
    const positions = [];

    m.players.forEach((p) => {
      p.tokens.forEach((prog, idx) => {
        const pos = getTokenPercentPos(p.color, idx, prog);
        const item = { player: p, idx, prog, pos };
        positions.push(item);
        if (prog >= 0 && prog <= 55) {
          if (!cellGroups.has(pos.key)) cellGroups.set(pos.key, []);
          cellGroups.get(pos.key).push(item);
        }
      });
    });

    const clusterOffsets = [
      [-1.05, -1.05],
      [1.05, -1.05],
      [-1.05, 1.05],
      [1.05, 1.05],
      [0, -1.35],
      [0, 1.35]
    ];

    positions.forEach((item) => {
      const tokenEl = m.tokenEls[`${item.player.color}_${item.idx}`];
      const group = cellGroups.get(item.pos.key);
      let { x, y } = item.pos;
      let isStacked = false;

      if (group && group.length > 1) {
        isStacked = true;
        const posInGroup = group.indexOf(item);
        const [ox, oy] = clusterOffsets[posInGroup % clusterOffsets.length];
        x += ox;
        y += oy;
      }

      tokenEl.style.left = `${x}%`;
      tokenEl.style.top = `${y}%`;

      const canInteract =
        m.phase === "MOVE" &&
        item.player.color === currentPlayer.color &&
        currentPlayer.type === "human" &&
        legalMoves.includes(item.idx);

      tokenEl.classList.toggle("movable", canInteract);
      tokenEl.classList.toggle("stacked", isStacked);
      tokenEl.classList.toggle("finished", item.pos.finished);
    });
  }

  function renderHudPlayers() {
    const m = appState.match;
    el.hudPlayersGrid.innerHTML = "";

    m.players.forEach((p, idx) => {
      const card = document.createElement("div");
      const isActive = idx === m.turnIndex && m.phase !== "OVER";
      card.className = `player-card ${p.color}${isActive ? " active-turn" : ""}${p.finishedOrder ? " finished-player" : ""}`;

      const roleLabel = p.type === "ai" ? "🤖 AI" : (p.type === "remote" ? "🌐 Online" : "👤 Local");
      const doneCount = p.tokens.filter((t) => t === 56).length;

      let pipsHtml = "";
      for (let i = 0; i < 4; i++) {
        pipsHtml += `<span class="home-pip ${p.color} ${i < doneCount ? "done" : ""}"></span>`;
      }

      card.innerHTML = `
        <div class="player-card-head">
          <div class="player-identity">
            <span class="swatch ${p.color}"></span>
            <span class="player-name">${escapeHtml(p.name)}</span>
          </div>
          <span class="player-role-tag">${p.finishedOrder ? `#${p.finishedOrder}` : roleLabel}</span>
        </div>
        <div class="home-pips">${pipsHtml}</div>
      `;
      el.hudPlayersGrid.appendChild(card);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    }[c]));
  }

  function canLocalUserAct() {
    const m = appState.match;
    if (!m || m.phase === "OVER" || m.phase === "ANIMATING") return false;
    const cp = m.players[m.turnIndex];
    return cp.type === "human";
  }

  function updateTurnUI() {
    const m = appState.match;
    if (!m) return;
    const cp = m.players[m.turnIndex];

    el.turnBadge.className = `turn-badge ${cp.color}`;
    el.turnBadge.textContent = `${cp.name.toUpperCase()}'S TURN`;

    const localCanRoll = m.phase === "ROLL" && cp.type === "human";
    el.rollDiceBtn.disabled = !localCanRoll;
    el.rollActionBtn.disabled = !localCanRoll;

    if (m.phase === "OVER") {
      el.turnPrompt.textContent = "Match Finished!";
    } else if (m.phase === "ROLL") {
      el.turnPrompt.textContent = cp.type === "human"
        ? "Tap dice or press Space"
        : (cp.type === "ai" ? "AI is thinking..." : `Waiting for ${cp.name}...`);
    } else if (m.phase === "MOVE") {
      el.turnPrompt.textContent = cp.type === "human"
        ? `Pick a glowing token (+${m.diceValue})`
        : `${cp.name} is moving...`;
    } else {
      el.turnPrompt.textContent = "Moving token...";
    }

    renderHudPlayers();
  }

  // =========================================================================
  // RULES & MOVE VALIDATION
  // =========================================================================
  function getLegalTokenIndices(player, dice) {
    if (!dice) return [];
    const legal = [];
    player.tokens.forEach((prog, idx) => {
      if (prog === -1) {
        if (dice === 6) legal.push(idx);
      } else if (prog < 56 && prog + dice <= 56) {
        legal.push(idx);
      }
    });
    return legal;
  }

  function onHumanRollClick() {
    if (!canLocalUserAct() || appState.match.phase !== "ROLL") return;
    const value = Math.floor(Math.random() * 6) + 1;
    executeDiceRoll(value, true);
  }

  function executeDiceRoll(value, broadcastIfOnline) {
    const m = appState.match;
    if (!m || m.phase !== "ROLL") return;
    const cp = m.players[m.turnIndex];

    if (broadcastIfOnline && m.isOnline) {
      net.send("roll_dice", { value });
    }

    m.phase = "ANIMATING";
    m.diceValue = value;
    updateTurnUI();

    sfx.diceRoll();
    el.diceCube.classList.add("rolling");
    el.rollNumberDisplay.textContent = "...";

    setTimeout(() => {
      el.diceCube.classList.remove("rolling");
      const rot = DICE_ROTATIONS[value];
      el.diceCube.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`;
      el.rollNumberDisplay.textContent = value;

      if (value === 6) {
        m.consecutiveSixes += 1;
      } else {
        m.consecutiveSixes = 0;
      }

      addLog(`🎲 ${cp.name} rolled a ${value}${value === 6 ? "!" : "."}`);

      // Three consecutive 6s rule
      if (m.ruleThreeSixes && m.consecutiveSixes >= 3) {
        addLog(`⚠️ ${cp.name} rolled three 6s in a row — turn forfeited!`, true);
        showToast(`${cp.name}: 3 sixes! Turn passed.`);
        m.consecutiveSixes = 0;
        setTimeout(() => advanceTurn(), 750);
        return;
      }

      const legal = getLegalTokenIndices(cp, value);
      if (legal.length === 0) {
        showToast(`${cp.name} has no legal moves`);
        setTimeout(() => advanceTurn(), 650);
        return;
      }

      m.phase = "MOVE";
      updateTurnUI();
      renderAllTokens();

      // Auto-move if enabled and only 1 distinct choice exists for a local human
      if (cp.type === "human" && m.ruleAutoSingle) {
        const distinctProgresses = new Set(legal.map((i) => cp.tokens[i]));
        if (legal.length === 1 || distinctProgresses.size === 1) {
          setTimeout(() => {
            if (appState.match && appState.match.phase === "MOVE") {
              executeTokenMove(cp.color, legal[0], true);
            }
          }, 260);
          return;
        }
      }

      // If AI turn (local or online host controlling bot)
      if (cp.type === "ai" && (!m.isOnline || net.isHost)) {
        aiTimeoutId = setTimeout(() => {
          const chosenIdx = chooseAIMove(cp, value, m.aiDifficulty);
          executeTokenMove(cp.color, chosenIdx, true);
        }, 420);
      }
    }, 480);
  }

  function handleTokenClick(color, tokenIndex) {
    const m = appState.match;
    if (!m || m.phase !== "MOVE") return;
    const cp = m.players[m.turnIndex];
    if (cp.color !== color || cp.type !== "human") return;
    const legal = getLegalTokenIndices(cp, m.diceValue);
    if (!legal.includes(tokenIndex)) return;

    executeTokenMove(color, tokenIndex, true);
  }

  async function executeTokenMove(color, tokenIndex, broadcastIfOnline) {
    const m = appState.match;
    if (!m || m.phase !== "MOVE") return;
    const player = m.players.find((p) => p.color === color);
    if (!player) return;

    if (broadcastIfOnline && m.isOnline) {
      net.send("move_token", { color, tokenIndex });
    }

    m.phase = "ANIMATING";
    updateTurnUI();
    renderAllTokens(); // Removes pulsing movable highlights during animation

    const dice = m.diceValue;
    const startProg = player.tokens[tokenIndex];
    const tokenEl = m.tokenEls[`${color}_${tokenIndex}`];

    if (startProg === -1) {
      // Exit home yard onto Start square (progress 0)
      player.tokens[tokenIndex] = 0;
      tokenEl.classList.add("hopping");
      sfx.hop(2);
      renderAllTokens();
      await wait(240);
      tokenEl.classList.remove("hopping");
      addLog(`🚀 ${player.name} brought a token onto the board!`);
    } else {
      // Step-by-step hop animation
      for (let step = 1; step <= dice; step++) {
        player.tokens[tokenIndex] = startProg + step;
        tokenEl.classList.add("hopping");
        sfx.hop(step);
        renderAllTokens();
        await wait(145);
        tokenEl.classList.remove("hopping");
        await wait(25);
      }
    }

    const endProg = player.tokens[tokenIndex];
    let capturedAny = false;
    let reachedHome = endProg === 56;

    // Check captures on non-safe outer track cells
    if (endProg >= 0 && endProg <= 50) {
      const globalIdx = getGlobalTrackIndex(color, endProg);
      if (!SAFE_TRACK_INDICES.has(globalIdx)) {
        m.players.forEach((other) => {
          if (other.color === color) return;
          other.tokens.forEach((otherProg, oIdx) => {
            if (otherProg >= 0 && otherProg <= 50) {
              const otherGlobal = getGlobalTrackIndex(other.color, otherProg);
              if (otherGlobal === globalIdx) {
                other.tokens[oIdx] = -1;
                capturedAny = true;
                addLog(`💥 ${player.name} captured ${other.name}'s token!`, true);
              }
            }
          });
        });

        if (capturedAny) {
          sfx.capture();
          showToast(`${player.name} captured a token! Bonus roll!`);
          renderAllTokens();
        }
      }
    }

    if (reachedHome) {
      sfx.homeReach();
      addLog(`🏠 ${player.name} got a token Home! (${player.tokens.filter((t) => t === 56).length}/4)`, true);
      showToast(`${player.name} reached Home! Bonus roll!`);
    }

    // Check if player finished all 4 tokens
    if (player.tokens.every((t) => t === 56) && !player.finishedOrder) {
      m.winners.push(player);
      player.finishedOrder = m.winners.length;
      renderHudPlayers();

      const unfinished = m.players.filter((p) => !p.finishedOrder);
      // End match when 1 player remains (or immediately in 2P)
      if (unfinished.length <= 1) {
        if (unfinished.length === 1) {
          unfinished[0].finishedOrder = m.winners.length + 1;
          m.winners.push(unfinished[0]);
        }
        finishMatch();
        return;
      } else {
        showToast(`🏆 ${player.name} finished #${player.finishedOrder}!`);
      }
    }

    // Grant bonus roll on 6, capture, or reaching home (unless player just finished all 4)
    const bonusRoll = !player.finishedOrder && (dice === 6 || capturedAny || reachedHome);
    if (bonusRoll) {
      m.phase = "ROLL";
      m.diceValue = null;
      updateTurnUI();
      maybeScheduleAI();
    } else {
      advanceTurn();
    }
  }

  function advanceTurn() {
    const m = appState.match;
    if (!m || m.phase === "OVER") return;

    m.consecutiveSixes = 0;
    m.diceValue = null;

    let attempts = 0;
    do {
      m.turnIndex = (m.turnIndex + 1) % m.players.length;
      attempts++;
    } while (m.players[m.turnIndex].finishedOrder && attempts <= m.players.length);

    m.phase = "ROLL";
    updateTurnUI();
    renderAllTokens();
    maybeScheduleAI();
  }

  function maybeScheduleAI() {
    const m = appState.match;
    if (!m || m.phase !== "ROLL") return;
    const cp = m.players[m.turnIndex];
    if (cp.type === "ai" && (!m.isOnline || net.isHost)) {
      clearTimeout(aiTimeoutId);
      aiTimeoutId = setTimeout(() => {
        const roll = Math.floor(Math.random() * 6) + 1;
        executeDiceRoll(roll, true);
      }, 620);
    }
  }

  function wait(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  // =========================================================================
  // SMART HEURISTIC AI
  // =========================================================================
  function chooseAIMove(aiPlayer, dice, difficulty) {
    const m = appState.match;
    const legal = getLegalTokenIndices(aiPlayer, dice);
    if (legal.length === 1 || difficulty === "easy") {
      return legal[Math.floor(Math.random() * legal.length)];
    }

    let bestIdx = legal[0];
    let bestScore = -Infinity;

    legal.forEach((idx) => {
      const curProg = aiPlayer.tokens[idx];
      const nextProg = curProg === -1 ? 0 : curProg + dice;
      let score = 0;

      // 1. Reaching center home
      if (nextProg === 56) score += 140;

      // 2. Exiting home yard on 6
      if (curProg === -1 && nextProg === 0) score += 85;

      // 3. Entering protected home stretch
      if (curProg <= 50 && nextProg >= 51) score += 55;

      // 4. Capturing an opponent or landing on safe tile
      if (nextProg >= 0 && nextProg <= 50) {
        const nextGlobal = getGlobalTrackIndex(aiPlayer.color, nextProg);
        if (SAFE_TRACK_INDICES.has(nextGlobal)) {
          score += 48;
        } else {
          // Check capture opportunity
          m.players.forEach((other) => {
            if (other.color === aiPlayer.color) return;
            other.tokens.forEach((op) => {
              if (op >= 0 && op <= 50 && getGlobalTrackIndex(other.color, op) === nextGlobal) {
                score += 130;
              }
            });
          });

          // Check if destination is within 1..6 steps ahead of an enemy
          const enemyThreatensDest = isSquareThreatened(aiPlayer.color, nextGlobal);
          if (enemyThreatensDest) score -= 35;
        }
      }

      // 5. Escaping danger from current square
      if (curProg >= 0 && curProg <= 50) {
        const curGlobal = getGlobalTrackIndex(aiPlayer.color, curProg);
        if (SAFE_TRACK_INDICES.has(curGlobal)) {
          score -= 18; // Slightly prefer keeping tokens on safe squares if another option is great
        } else if (isSquareThreatened(aiPlayer.color, curGlobal)) {
          score += 42;
        }
      }

      // 6. Prefer advancing further tokens slightly
      score += nextProg * 0.45 + Math.random() * 2;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });

    return bestIdx;
  }

  function isSquareThreatened(myColor, globalIdx) {
    const m = appState.match;
    return m.players.some((other) => {
      if (other.color === myColor) return false;
      return other.tokens.some((op) => {
        if (op < 0 || op > 50) return false;
        const otherGlobal = getGlobalTrackIndex(other.color, op);
        const dist = (globalIdx - otherGlobal + 52) % 52;
        return dist >= 1 && dist <= 6;
      });
    });
  }

  // =========================================================================
  // VICTORY & CONFETTI CELEBRATION
  // =========================================================================
  function finishMatch() {
    const m = appState.match;
    m.phase = "OVER";
    updateTurnUI();
    sfx.winFanfare();

    const champ = m.winners[0];
    el.winnerHeading.textContent = `${champ.name} Wins!`;
    el.winnerSubtext.textContent = `${COLOR_LABELS[champ.color]} got all 4 tokens safely home.`;

    el.rankingsList.innerHTML = "";
    const medals = ["🥇", "🥈", "🥉", "4️⃣"];
    m.winners.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = "rank-item";
      row.innerHTML = `
        <span>${medals[idx] || "#"} ${escapeHtml(p.name)}</span>
        <span class="swatch ${p.color}"></span>
      `;
      el.rankingsList.appendChild(row);
    });

    el.victoryModal.classList.remove("hidden");
    launchConfetti();
  }

  function launchConfetti() {
    const canvas = el.confettiCanvas;
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const palette = ["#ef4444", "#10b981", "#f59e0b", "#3b82f6", "#a855f7", "#ffffff"];
    const pieces = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 200,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 4.5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.2,
      color: palette[Math.floor(Math.random() * palette.length)]
    }));

    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      frame++;
      if (frame < 165) {
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    requestAnimationFrame(tick);
  }

  function returnToLobby() {
    clearTimeout(aiTimeoutId);
    if (appState.match && appState.match.isOnline) {
      net.send("leave_room");
      appState.currentRoom = null;
      renderWaitingRoom();
    }
    appState.match = null;
    el.victoryModal.classList.add("hidden");
    el.gameView.classList.add("hidden");
    el.lobbyView.classList.remove("hidden");
    el.backToLobbyBtn.classList.add("hidden");
    el.modeSubtitle.textContent = "Classic Strategy Board Game";
  }

  // =========================================================================
  // EVENT LISTENERS
  // =========================================================================
  document.querySelectorAll("[data-select-mode]").forEach((btn) => {
    btn.addEventListener("click", () => openModeSetup(btn.dataset.selectMode));
  });

  document.getElementById("closeSetupBtn").addEventListener("click", () => {
    el.setupPanel.classList.add("hidden");
    el.lobbyView.classList.add("centered");
    document.querySelectorAll(".mode-card").forEach((c) => c.classList.remove("active-mode"));
  });

  document.getElementById("closeOnlineBtn").addEventListener("click", () => {
    if (appState.currentRoom) {
      net.send("leave_room");
      appState.currentRoom = null;
      renderWaitingRoom();
    }
    el.setupPanel.classList.add("hidden");
    el.lobbyView.classList.add("centered");
    document.querySelectorAll(".mode-card").forEach((c) => c.classList.remove("active-mode"));
  });

  document.querySelectorAll("[data-count]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.offlineCount = Number(btn.dataset.count);
      document.querySelectorAll("[data-count]").forEach((b) => b.classList.toggle("active", b === btn));
      renderPlayerSlots();
    });
  });

  document.querySelectorAll("[data-diff]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.aiDifficulty = btn.dataset.diff;
      document.querySelectorAll("[data-diff]").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.querySelectorAll("[data-ocount]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.onlineCount = Number(btn.dataset.ocount);
      document.querySelectorAll("[data-ocount]").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.getElementById("startOfflineGameBtn").addEventListener("click", startOfflineMatch);

  // Online Room Buttons
  document.getElementById("createRoomBtn").addEventListener("click", async () => {
    const playerName = (el.onlinePlayerName.value || "Host").trim();
    try {
      await net.send("create_room", { playerName, maxPlayers: appState.onlineCount });
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("joinRoomBtn").addEventListener("click", async () => {
    const code = (el.joinRoomCodeInput.value || "").trim().toUpperCase();
    const playerName = (el.onlinePlayerName.value || "Guest").trim();
    if (!code) {
      showToast("Please enter a room code");
      return;
    }
    try {
      await net.send("join_room", { code, playerName });
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("copyInviteLinkBtn").addEventListener("click", () => {
    if (!appState.currentRoom) return;
    const baseUrl = window.location.href.split("?")[0];
    const params = new URLSearchParams({ room: appState.currentRoom.code });
    if (net.firebaseDbUrl) {
      params.set("fb", net.firebaseDbUrl);
    } else if (net.wsUrl) {
      params.set("ws", net.wsUrl);
    }
    const inviteUrl = `${baseUrl}?${params.toString()}`;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    showToast(`Invite link copied! (${appState.currentRoom.code})`);
  });

  document.getElementById("copyRoomCodeBtn").addEventListener("click", () => {
    if (!appState.currentRoom) return;
    navigator.clipboard?.writeText(appState.currentRoom.code).catch(() => {});
    showToast(`Copied room code: ${appState.currentRoom.code}`);
  });

  document.getElementById("leaveRoomBtn").addEventListener("click", () => {
    net.send("leave_room");
    appState.currentRoom = null;
    renderWaitingRoom();
  });

  el.fillBotsBtn.addEventListener("click", () => net.send("fill_bots"));
  el.startOnlineMatchBtn.addEventListener("click", () => net.send("start_game"));

  // Dice & Keyboard Spacebar
  el.rollDiceBtn.addEventListener("click", onHumanRollClick);
  el.rollActionBtn.addEventListener("click", onHumanRollClick);

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && document.activeElement.tagName !== "INPUT") {
      if (appState.match && appState.match.phase === "ROLL" && canLocalUserAct()) {
        e.preventDefault();
        onHumanRollClick();
      }
    }
  });

  // Chat & Quick Emoji
  document.querySelectorAll("[data-emoji]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!appState.match) return;
      const emoji = btn.dataset.emoji;
      const sender = appState.match.players.find((p) => p.type === "human")?.name || "Player";
      addLog(`${emoji} ${sender} reacted ${emoji}`, true);
      if (appState.match.isOnline) {
        net.send("chat", { sender, text: emoji });
      }
    });
  });

  el.chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = el.chatInput.value.trim();
    if (!text || !appState.match) return;
    const me = appState.match.players.find((p) => p.id === net.clientId);
    const sender = me ? me.name : "Player";
    addLog(`💬 ${sender}: ${text}`, true);
    net.send("chat", { sender, text });
    el.chatInput.value = "";
  });

  // Sound, Restart, Lobby, Modals
  el.soundToggleBtn.addEventListener("click", () => {
    sfx.enabled = !sfx.enabled;
    el.soundIcon.textContent = sfx.enabled ? "🔊" : "🔇";
    showToast(sfx.enabled ? "Sound enabled" : "Sound muted");
  });

  el.backToLobbyBtn.addEventListener("click", returnToLobby);
  el.victoryLobbyBtn.addEventListener("click", returnToLobby);

  el.restartMatchBtn.addEventListener("click", () => {
    if (!appState.match || appState.match.isOnline) return;
    startOfflineMatch();
  });

  el.playAgainBtn.addEventListener("click", () => {
    if (appState.match && appState.match.isOnline) {
      if (net.isHost && appState.currentRoom) {
        net.send("start_game");
      } else {
        returnToLobby();
      }
    } else {
      startOfflineMatch();
    }
  });

  document.getElementById("rulesModalBtn").addEventListener("click", () => {
    el.rulesModal.classList.remove("hidden");
  });

  function openBackendModal() {
    updateBackendBanner();
    el.backendModal.classList.remove("hidden");
  }

  el.backendInfoBtn.addEventListener("click", openBackendModal);
  document.getElementById("openBackendFromLobby").addEventListener("click", openBackendModal);

  document.getElementById("saveBackendBtn").addEventListener("click", () => {
    net.setFirebaseUrl(el.firebaseUrlInput.value);
    net.setBackendUrl(el.wsUrlInput.value);
    updateBackendBanner();
    el.backendModal.classList.add("hidden");
    const mode = net.getTransportMode();
    showToast(mode === "firebase" ? "Firebase Realtime DB saved!" : (mode === "ws" ? "WebSocket URL saved!" : "Switched to Free P2P Mode"));
  });

  document.getElementById("clearBackendBtn").addEventListener("click", () => {
    el.firebaseUrlInput.value = "";
    el.wsUrlInput.value = "";
    net.setFirebaseUrl("");
    net.setBackendUrl("");
    updateBackendBanner();
    el.backendModal.classList.add("hidden");
    showToast(net.isPeerAvailable() ? "Using Free P2P Mode" : "Using Multi-Tab Demo Mode");
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.closeModal).classList.add("hidden");
    });
  });

  // Initial state: center the hero banner unless ?room=CODE invite link is present
  el.lobbyView.classList.add("centered");

  const urlParams = new URLSearchParams(window.location.search);
  const fbParam = urlParams.get("fb");
  const wsParam = urlParams.get("ws");
  if (fbParam) {
    net.setFirebaseUrl(fbParam);
  }
  if (wsParam) {
    net.setBackendUrl(wsParam);
  }
  updateBackendBanner();

  // Auto-detect same-origin Ludo WebSocket server (when served by server.js)
  if (!net.firebaseDbUrl && !net.wsUrl && window.location.protocol.startsWith("http")) {
    fetch("/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.ok) {
          const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
          net.setBackendUrl(`${proto}//${window.location.host}`);
          updateBackendBanner();
        }
      })
      .catch(() => {});
  }

  const inviteRoom = urlParams.get("room");
  if (inviteRoom) {
    openModeSetup("online");
    el.joinRoomCodeInput.value = inviteRoom.trim().toUpperCase();
    el.onlinePlayerName.focus();
    showToast(`Room ${el.joinRoomCodeInput.value} ready! Enter name & click Join.`);
  }
})();
