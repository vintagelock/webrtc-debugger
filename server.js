// server.js
const express = require('express');
const http = require('http');
const WebSocket = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

let peers = [];

wss.on('connection', (ws) => {
  peers.push(ws);
  console.log(`?? Client connected. Total peers: ${peers.length}`);

  // Optional welcome message
  ws.send(JSON.stringify({ type: 'system', message: '? Connected to WebRTC signaling server' }));

  ws.on('message', (message) => {
    // Relay message to all other peers (perfect for multi-peer testing)
    peers.forEach(peer => {
      if (peer !== ws && peer.readyState === WebSocket.OPEN) {
        peer.send(message);
      }
    });
  });

  ws.on('close', () => {
    peers = peers.filter(p => p !== ws);
    console.log(`?? Client disconnected. Total peers: ${peers.length}`);
  });
});

// NEW: ICE config API endpoint
app.get('/api/v1/iceconfig', (req, res) => {
  res.json({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'turn:192.168.3.53:3478', username: 'test', credential: 'test123' }
    ],
    comment: 'Dynamically served ICE configuration - add more TURN servers here in production'
  });
});

app.use(express.static('public'));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`?? WebRTC Signaling + ICE Config Server running at http://localhost:${PORT}`);
  console.log(`   ICE config available at http://localhost:${PORT}/api/v1/iceconfig`);
});