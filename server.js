const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 8080;
const COLORS = ["red", "green", "yellow", "blue"];
const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

// roomCode -> { code, maxPlayers, hostId, started, seats: [...], clients: Map<playerId, ws> }
const rooms = new Map();

// =========================================================================
// ZERO-DEPENDENCY RFC 6455 WEBSOCKET IMPLEMENTATION
// =========================================================================
function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function attachWebSocket(socket, onMessage, onClose) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  let fragChunks = [];
  let fragOpcode = 0;

  const client = {
    readyState: 1,
    _playerId: null,
    _roomCode: null,
    sendText(text) {
      if (closed || socket.destroyed) return;
      socket.write(encodeWsFrame(0x1, Buffer.from(text, "utf8")));
    },
    close() {
      if (closed) return;
      closed = true;
      client.readyState = 3;
      try {
        socket.end(encodeWsFrame(0x8, Buffer.alloc(0)));
      } catch (_) {}
    }
  };

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;

      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = masked ? buffer[offset + i] ^ maskKey[i % 4] : buffer[offset + i];
      }
      buffer = buffer.subarray(offset + payloadLen);

      if (opcode === 0x8) {
        client.close();
        onClose();
        return;
      }
      if (opcode === 0x9) {
        if (!closed && !socket.destroyed) socket.write(encodeWsFrame(0xA, payload));
        continue;
      }
      if (opcode === 0xA) continue;

      if (opcode === 0x1 || opcode === 0x2) {
        fragOpcode = opcode;
        fragChunks = [payload];
      } else if (opcode === 0x0) {
        fragChunks.push(payload);
      }

      if (fin && (fragOpcode === 0x1 || fragOpcode === 0x2)) {
        const full = Buffer.concat(fragChunks);
        fragChunks = [];
        fragOpcode = 0;
        onMessage(full.toString("utf8"));
      }
    }
  });

  socket.on("close", () => {
    if (!closed) {
      closed = true;
      client.readyState = 3;
      onClose();
    }
  });
  socket.on("error", () => {});

  return client;
}

// =========================================================================
// HTTP SERVER (STATIC FRONTEND + /health)
// =========================================================================
const server = http.createServer((req, res) => {
  const reqPath = (req.url || "/").split("?")[0];
  if (reqPath === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  const safePath = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const filePath = path.join(__dirname, path.normalize(safePath));

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
});

// =========================================================================
// LUDO ROOM & GAMEPLAY RELAY LOGIC
// =========================================================================
function generateCode() {
  let code;
  do {
    code = Math.random().toString(36).substring(2, 8).toUpperCase();
  } while (rooms.has(code));
  return code;
}

function serializeRoom(room) {
  return {
    code: room.code,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    started: room.started,
    seats: room.seats
  };
}

function sendJson(ws, data) {
  if (ws && ws.readyState === 1) {
    ws.sendText(JSON.stringify(data));
  }
}

function broadcastRoom(room, data, excludePlayerId = null) {
  room.clients.forEach((clientWs, pid) => {
    if (pid !== excludePlayerId) {
      sendJson(clientWs, data);
    }
  });
}

function removePlayerFromRoom(room, playerId) {
  if (!room || !playerId) return;
  room.clients.delete(playerId);
  room.seats.forEach((s) => {
    if (s.playerId === playerId) {
      s.playerId = null;
      s.name = null;
    }
  });

  if (room.clients.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === playerId) {
    const nextHost = room.seats.find((s) => s.playerId && !s.isBot);
    if (nextHost) room.hostId = nextHost.playerId;
  }

  broadcastRoom(room, { type: "room_state", room: serializeRoom(room) });
}

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const acceptKey = crypto
    .createHash("sha1")
    .update(key + WS_MAGIC)
    .digest("base64");

  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
  );

  const ws = attachWebSocket(
    socket,
    (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      const { type, roomCode, playerId, payload = {} } = msg;
      if (!type || !playerId) return;
      ws._playerId = playerId;

      if (type === "create_room") {
        if (ws._roomCode && rooms.has(ws._roomCode)) {
          removePlayerFromRoom(rooms.get(ws._roomCode), playerId);
        }
        const code = generateCode();
        const maxPlayers = Number(payload.maxPlayers) || 4;
        const activeColors = maxPlayers === 2 ? ["red", "yellow"] : COLORS.slice(0, maxPlayers);
        const room = {
          code,
          maxPlayers,
          hostId: playerId,
          started: false,
          seats: activeColors.map((color, idx) => ({
            color,
            playerId: idx === 0 ? playerId : null,
            name: idx === 0 ? (payload.playerName || "Host") : null,
            isBot: false
          })),
          clients: new Map([[playerId, ws]])
        };
        rooms.set(code, room);
        ws._roomCode = code;
        sendJson(ws, { type: "room_state", room: serializeRoom(room) });
        return;
      }

      if (type === "join_room") {
        const code = String(payload.code || roomCode || "").trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: "error", message: `Room "${code}" not found.` });
          return;
        }
        if (room.started) {
          sendJson(ws, { type: "error", message: "Match already started in this room." });
          return;
        }

        const existing = room.seats.find((s) => s.playerId === playerId);
        if (!existing) {
          const openSeat = room.seats.find((s) => !s.playerId && !s.isBot);
          if (!openSeat) {
            sendJson(ws, { type: "error", message: "Room is full." });
            return;
          }
          openSeat.playerId = playerId;
          openSeat.name = payload.playerName || "Guest";
        }

        room.clients.set(playerId, ws);
        ws._roomCode = code;
        broadcastRoom(room, { type: "room_state", room: serializeRoom(room) });
        return;
      }

      const activeCode = (roomCode || ws._roomCode || "").toUpperCase();
      const room = rooms.get(activeCode);
      if (!room) return;

      if (type === "fill_bots") {
        if (room.hostId !== playerId) return;
        let botNum = 1;
        room.seats.forEach((s) => {
          if (!s.playerId && !s.isBot) {
            s.isBot = true;
            s.playerId = `bot_${s.color}`;
            s.name = `Bot ${botNum++}`;
          }
        });
        broadcastRoom(room, { type: "room_state", room: serializeRoom(room) });
        return;
      }

      if (type === "start_game") {
        if (room.hostId !== playerId) return;
        room.started = true;
        broadcastRoom(room, { type: "game_started", room: serializeRoom(room) });
        return;
      }

      if (type === "leave_room") {
        removePlayerFromRoom(room, playerId);
        ws._roomCode = null;
        return;
      }

      if (type === "roll_dice" || type === "move_token" || type === "chat") {
        broadcastRoom(room, { type, roomCode: room.code, playerId, payload }, playerId);
      }
    },
    () => {
      if (ws._roomCode && rooms.has(ws._roomCode)) {
        removePlayerFromRoom(rooms.get(ws._roomCode), ws._playerId);
      }
    }
  );
});

server.listen(PORT, () => {
  console.log(`Ludo Royale WebSocket server running on http://localhost:${PORT}`);
});
