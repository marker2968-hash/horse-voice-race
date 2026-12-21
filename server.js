const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const rooms = new Map();

function roomFor(code) {
  if (!rooms.has(code)) rooms.set(code, { players: new Map(), startedAt: null, endsAt: null, timer: null });
  return rooms.get(code);
}
function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function snapshot(room) {
  return [...room.players.values()].map(p => ({
    id: p.id, name: p.name, level: p.level || 0, progress: p.progress || 0,
    finished: !!p.finished
  })).sort((a,b) => b.progress - a.progress);
}
function broadcast(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = { type: "state", players: snapshot(room), startedAt: room.startedAt, endsAt: room.endsAt };
  for (const ws of wss.clients) if (ws.roomCode === code) send(ws, state);
}
function finish(code) {
  const room = rooms.get(code);
  if (!room) return;
  room.startedAt = null;
  room.endsAt = null;
  room.timer = null;
  for (const p of room.players.values()) { p.level = 0; }
  for (const ws of wss.clients) if (ws.roomCode === code) send(ws, { type: "finished", results: snapshot(room) });
  broadcast(code);
}

const server = http.createServer((req, res) => {
  let pathname = decodeURIComponent((req.url || "/").split("?")[0]);
  if (pathname === "/") pathname = "/index.html";
  const file = path.join(PUBLIC, pathname);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const ext = path.extname(file);
    const types = { ".html":"text/html; charset=utf-8", ".css":"text/css", ".js":"text/javascript" };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(data);
  });
});
const wss = new WebSocket.Server({ server });

wss.on("connection", ws => {
  ws.on("message", raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "join") {
      const code = String(msg.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0,8);
      if (!code) return send(ws, { type:"error", message:"Введите код комнаты." });
      const room = roomFor(code);
      if (room.players.size >= 300) return send(ws, { type:"error", message:"Комната заполнена (лимит 300)." });
      const id = crypto.randomUUID();
      const player = { id, name: String(msg.name || "Участник").slice(0,24), level:0, progress:0, finished:false };
      room.players.set(id, player);
      ws.roomCode = code; ws.playerId = id; ws.role = "player";
      send(ws, { type:"joined", id, code, players: room.players.size, startedAt: room.startedAt, endsAt: room.endsAt });
      broadcast(code);
    }
    if (msg.type === "host") {
      const code = String(msg.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0,8);
      if (!code) return;
      roomFor(code); ws.roomCode = code; ws.role = "host";
      send(ws, { type:"hosted", code });
      broadcast(code);
    }
    if (msg.type === "start" && ws.role === "host") {
      const room = rooms.get(ws.roomCode);
      if (!room || room.startedAt) return;
      room.startedAt = Date.now(); room.endsAt = room.startedAt + 60000;
      for (const p of room.players.values()) { p.progress = 0; p.finished = false; }
      for (const client of wss.clients) if (client.roomCode === ws.roomCode) send(client, { type:"start", startedAt:room.startedAt, endsAt:room.endsAt });
      room.timer = setTimeout(() => finish(ws.roomCode), 60000);
      broadcast(ws.roomCode);
    }
    if (msg.type === "reset" && ws.role === "host") {
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      if (room.timer) clearTimeout(room.timer);
      room.startedAt = null; room.endsAt = null; room.timer = null;
      for (const p of room.players.values()) { p.progress = 0; p.level = 0; p.finished = false; }
      broadcast(ws.roomCode);
    }
    if (msg.type === "voice" && ws.role === "player") {
      const room = rooms.get(ws.roomCode), p = room && room.players.get(ws.playerId);
      if (!p || !room.startedAt || Date.now() > room.endsAt) return;
      const level = Math.max(0, Math.min(1, Number(msg.level) || 0));
      p.level = level;
      // Noise gate + nonlinear response; progress accumulates only while the mic hears a strong voice.
      const drive = Math.max(0, (level - 0.045) / 0.30);
      p.progress = Math.min(100, p.progress + Math.min(1, drive) * 0.72);
      if (p.progress >= 100) p.finished = true;
      if (!room.lastBroadcast || Date.now() - room.lastBroadcast > 100) {
        room.lastBroadcast = Date.now(); broadcast(ws.roomCode);
      }
    }
  });
  ws.on("close", () => {
    if (ws.role === "player" && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room) { room.players.delete(ws.playerId); broadcast(ws.roomCode); }
    }
  });
});
server.listen(PORT, () => console.log(`Horse Voice Race listening on ${PORT}`));
