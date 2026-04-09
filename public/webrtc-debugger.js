// ====================== webrtc-debugger.js ======================

const WebRTCDebugger = (() => {
  // ==================== STATE ====================
  const state = {
    theme: 'dark',
    connected: false,
    ws: null,
    peerConnection: null,
    dataChannels: {},
    activeDataChannel: null,
    iceCandidatesBuffer: [],
    messageQueue: [],
    bytesReceived: 0,
    bytesSent: 0,
    roundTripTime: 0,
    statsInterval: null,
    debugMode: false,
    autoReconnect: true,

    signaling: {
      url: `ws://${location.hostname}:3000`,
      protocol: 'json',
    },

    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'turn:192.168.3.53:3478', username: 'test', credential: 'test123' },
    ],

    templates: {
      ping: JSON.stringify({ type: 'ping', timestamp: Date.now() }, null, 2),
      echo: JSON.stringify({ type: 'echo', message: 'Please echo this message back' }, null, 2),
      large: JSON.stringify({ type: 'large', data: Array.from({ length: 50 }, (_, i) => ({ id: i, value: `Item ${i}` })) }, null, 2),
      stress: JSON.stringify({ type: 'stress', repeats: 20, delay: 50 }, null, 2),
      binary: 'Binary data test payload',
    },

    transferredFiles: [],
    pendingFiles: [],
    receivedFileChunks: new Map(),
  };

  // ==================== DOM ELEMENTS ====================
  const els = {
    wsStatus: document.getElementById('wsStatus'),
    peerStatus: document.getElementById('peerStatus'),
    channelStatus: document.getElementById('channelStatus'),
    bytesReceived: document.getElementById('bytesReceived'),
    bytesSent: document.getElementById('bytesSent'),
    rtt: document.getElementById('rtt'),

    messageInput: document.getElementById('messageInput'),
    sendBtn: document.getElementById('sendBtn'),
    logContent: document.getElementById('logContent'),
    clearLogBtn: document.getElementById('clearLogBtn'),
    exportLogBtn: document.getElementById('exportLogBtn'),
    queueBadge: document.getElementById('queueBadge'),

    fileDrop: document.getElementById('fileDrop'),
    fileInput: document.getElementById('fileInput'),
    fileProgress: document.getElementById('fileProgress'),
    fileStatus: document.getElementById('fileStatus'),
    fileList: document.getElementById('fileList'),

    templateBtns: document.querySelectorAll('.template-btn'),
    templateEditor: document.getElementById('templateEditor'),
    sendTemplateBtn: document.getElementById('sendTemplateBtn'),

    consoleInput: document.getElementById('consoleInput'),
    consoleOutput: document.getElementById('consoleOutput'),

    bandwidthChartCanvas: document.getElementById('bandwidthChart'),
    messageSizeChartCanvas: document.getElementById('messageSizeChart'),
    pauseStatsBtn: document.getElementById('pauseStatsBtn'),
    pauseSizeBtn: document.getElementById('pauseSizeBtn'),

    timeline: document.getElementById('timeline'),
    clearTimelineBtn: document.getElementById('clearTimelineBtn'),
    messageInspector: document.getElementById('messageInspector'),
    clearInspectorBtn: document.getElementById('clearInspectorBtn'),

    iceServersList: document.getElementById('iceServersList'),
    addIceServerBtn: document.getElementById('addIceServerBtn'),
    fetchIceConfigBtn: document.getElementById('fetchIceConfigBtn'),
    applyIceConfigBtn: document.getElementById('applyIceConfigBtn'),

    channelsList: document.getElementById('channelsList'),
    createChannelBtn: document.getElementById('createChannelBtn'),
    channelName: document.getElementById('channelName'),
    channelOrdered: document.getElementById('channelOrdered'),
    channelMaxRetransmits: document.getElementById('channelMaxRetransmits'),

    signalingUrl: document.getElementById('signalingUrl'),
    signalingProtocol: document.getElementById('signalingProtocol'),
    autoReconnect: document.getElementById('autoReconnect'),
    applySignalingBtn: document.getElementById('applySignalingBtn'),

    tabs: document.querySelectorAll('.tab'),
    tabContents: document.querySelectorAll('.tab-content'),

    themeToggle: document.getElementById('themeToggle'),
    themeIcon: document.getElementById('themeIcon'),
    connectionBtn: document.getElementById('connectionBtn'),
    connectionBtnText: document.getElementById('connectionBtnText'),
    connectionBtnIcon: document.getElementById('connectionBtnIcon'),

    saveConfigBtn: document.getElementById('saveConfigBtn'),
    loadConfigBtn: document.getElementById('loadConfigBtn'),
  };

  // ==================== TEMPLATES ====================
  const templates = {
    iceServer: document.getElementById('iceServerTemplate'),
    logEntry: document.getElementById('logEntryTemplate'),
    timelineEvent: document.getElementById('timelineEventTemplate'),
    messageDetail: document.getElementById('messageDetailTemplate'),
    channelItem: document.getElementById('channelItemTemplate'),
    fileItem: document.getElementById('fileItemTemplate'),
  };

  // ==================== UTILS ====================
  const utils = {
    formatBytes: (bytes, decimals = 2) => {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const dm = decimals < 0 ? 0 : decimals;
      const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / k ** i).toFixed(dm)) + ' ' + sizes[i];
    },
    formatTimestamp: (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    getMessageSize: (data) => {
      if (typeof data === 'string') return new Blob([data]).size;
      if (data instanceof ArrayBuffer) return data.byteLength;
      if (data instanceof Blob) return data.size;
      try { return new Blob([JSON.stringify(data)]).size; } catch { return 0; }
    },
    truncate: (text, max = 120) => text.length > max ? text.slice(0, max) + '…' : text,
    download: (filename, content, type = 'application/octet-stream') => {
      const blob = content instanceof Blob ? content : new Blob([content], { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    },
  };

  // ==================== LOGGER ====================
  const logger = {
    log: (message, type = 'info') => {
      const entry = templates.logEntry.content.cloneNode(true).querySelector('.log-entry');
      entry.querySelector('.log-timestamp').textContent = utils.formatTimestamp(Date.now());
      const typeEl = entry.querySelector('.log-type');
      typeEl.textContent = type.toUpperCase();
      typeEl.classList.add(`type-${type}`);
      entry.querySelector('.log-message').textContent = message;
      els.logContent.appendChild(entry);
      els.logContent.scrollTop = els.logContent.scrollHeight;
      if (state.debugMode) console.log(`[${type.toUpperCase()}] ${message}`);
    },
    info: (m) => logger.log(m, 'info'),
    success: (m) => logger.log(m, 'success'),
    warning: (m) => logger.log(m, 'warning'),
    error: (m) => logger.log(m, 'error'),
    clear: () => els.logContent.innerHTML = '',
    export: () => {
      const text = Array.from(els.logContent.querySelectorAll('.log-entry'))
        .map(e => `[${e.querySelector('.log-timestamp').textContent}] [${e.querySelector('.log-type').textContent}] ${e.querySelector('.log-message').textContent}`)
        .join('\n');
      utils.download(`webrtc-log-${new Date().toISOString()}.txt`, text);
    }
  };

  // ==================== CHARTS ====================
  let bandwidthChart, messageSizeChart;
  function initCharts() {
    bandwidthChart = new Chart(els.bandwidthChartCanvas, {
      data: { labels: [], datasets: [
        { label: 'Received', borderColor: '#4caf50', backgroundColor: 'rgba(76,175,80,0.15)', fill: true, data: [] },
        { label: 'Sent', borderColor: '#2196f3', backgroundColor: 'rgba(33,150,243,0.15)', fill: true, data: [] }
      ]}
    });
    messageSizeChart = new Chart(els.messageSizeChartCanvas, {
      data: { labels: [], datasets: [
        { label: 'Incoming', borderColor: '#ff9800', backgroundColor: 'rgba(255,152,0,0.15)', fill: true, data: [] },
        { label: 'Outgoing', borderColor: '#f44336', backgroundColor: 'rgba(244,67,54,0.15)', fill: true, data: [] }
      ]}
    });
  }

  // ==================== FETCH ICE CONFIG ====================
  async function fetchIceConfig() {
    try {
      const url = `http://${location.hostname}:3000/api/v1/iceconfig`;
      logger.info(`Fetching ICE config from ${url}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();

      els.iceServersList.innerHTML = '';
      data.iceServers.forEach(srv => {
        const clone = templates.iceServer.content.cloneNode(true);
        const group = clone.querySelector('.form-group');
        group.querySelector('.ice-url').value = srv.urls || '';
        if (srv.username) group.querySelector('.ice-username').value = srv.username;
        if (srv.credential) group.querySelector('.ice-credential').value = srv.credential;
        els.iceServersList.appendChild(group);
      });
      logger.success('ICE servers loaded from server');
    } catch (e) {
      logger.error(`Failed to fetch ICE config: ${e.message}`);
    }
  }

  // ==================== FILE TRANSFER ====================
  const CHUNK_SIZE = 16384;

  function updateFileProgress(percent) {
    els.fileProgress.style.width = `${percent}%`;
  }

  function updateFileList() {
    els.fileList.innerHTML = '';
    if (state.transferredFiles.length === 0) {
      els.fileList.innerHTML = '<div class="no-events">No files transferred yet</div>';
      return;
    }
    [...state.transferredFiles].sort((a, b) => b.timestamp - a.timestamp).forEach(file => {
      const clone = templates.fileItem.content.cloneNode(true);
      const item = clone.querySelector('.log-entry');
      item.querySelector('.font-bold').textContent = file.name;
      item.querySelector('.text-secondary').textContent = 
        `${utils.formatTimestamp(file.timestamp)} — ${utils.formatBytes(file.size)} — ${file.direction === 'outgoing' ? 'Sent' : 'Received'}`;
      const btn = item.querySelector('.btn');
      btn.textContent = file.direction === 'incoming' && file.blob ? 'Download' : 'Sent';
      if (file.direction === 'incoming' && file.blob) {
        btn.addEventListener('click', () => utils.download(file.name, file.blob, file.type));
      } else {
        btn.disabled = true;
      }
      els.fileList.appendChild(item);
    });
  }

  function sendFile(file) {
    if (!state.activeDataChannel || state.activeDataChannel.readyState !== 'open') {
      logger.error('No active open data channel');
      return;
    }

    const fileId = Date.now();
    let offset = 0;
    const reader = new FileReader();

    sendMessage(JSON.stringify({ type: 'file-info', id: fileId, name: file.name, size: file.size, fileType: file.type }));

    reader.onload = (e) => {
      state.activeDataChannel.send(e.target.result);
      offset += e.target.result.byteLength;
      const progress = Math.round((offset / file.size) * 100);
      updateFileProgress(progress);
      els.fileStatus.textContent = `Sending ${file.name} (${progress}%)`;

      if (offset < file.size) {
        const slice = file.slice(offset, offset + CHUNK_SIZE);
        reader.readAsArrayBuffer(slice);
      } else {
        sendMessage(JSON.stringify({ type: 'file-complete', id: fileId }));
        state.transferredFiles.push({
          id: fileId, name: file.name, size: file.size, type: file.type,
          timestamp: Date.now(), direction: 'outgoing'
        });
        updateFileList();
        updateFileProgress(0);
        els.fileStatus.textContent = '';
        logger.success(`File sent: ${file.name}`);
      }
    };

    reader.readAsArrayBuffer(file.slice(0, CHUNK_SIZE));
  }

  function handleFileChunk(data, fileInfo) {
    if (!state.receivedFileChunks.has(fileInfo.id)) {
      state.receivedFileChunks.set(fileInfo.id, { chunks: [], ...fileInfo });
    }
    const f = state.receivedFileChunks.get(fileInfo.id);
    f.chunks.push(data);

    if (f.chunks.reduce((sum, c) => sum + c.byteLength, 0) >= f.size) {
      const blob = new Blob(f.chunks, { type: f.fileType });
      state.transferredFiles.push({
        id: f.id, name: f.name, size: f.size, type: f.fileType,
        timestamp: Date.now(), direction: 'incoming', blob
      });
      state.receivedFileChunks.delete(f.id);
      updateFileList();
      logger.success(`File received: ${f.name}`);
    }
  }

  // ==================== WEBRTC CORE ====================
  function getIceServersFromUI() {
    const servers = [];
    els.iceServersList.querySelectorAll('.form-group').forEach(group => {
      const url = group.querySelector('.ice-url').value.trim();
      if (!url) return;
      const srv = { urls: url };
      const username = group.querySelector('.ice-username').value.trim();
      const credential = group.querySelector('.ice-credential').value.trim();
      if (username) srv.username = username;
      if (credential) srv.credential = credential;
      servers.push(srv);
    });
    return servers.length ? servers : state.iceServers;
  }

  function createPeerConnection() {
    const config = { iceServers: getIceServersFromUI() };
    state.peerConnection = new RTCPeerConnection(config);

    state.peerConnection.oniceconnectionstatechange = () => {
      const s = state.peerConnection.iceConnectionState;
      logger.info(`ICE state: ${s}`);
      timeline.addEvent('ICE State Change', s, getStateEventType(s));
      updateStatusIndicators();
    };

    state.peerConnection.onconnectionstatechange = () => {
      const s = state.peerConnection.connectionState;
      logger.info(`Connection state: ${s}`);
      timeline.addEvent('Connection State', s, getStateEventType(s));
      updateStatusIndicators();
      if (s === 'connected') processPendingMessages();
    };

    state.peerConnection.ondatachannel = (e) => {
      logger.success(`Received data channel: ${e.channel.label}`);
      setupDataChannel(e.channel);
    };

    state.peerConnection.onicecandidate = (e) => {
      if (e.candidate) sendSignalingMessage({ type: 'candidate', candidate: e.candidate });
    };

    // Create initial channel
    const name = els.channelName.value || 'chat';
    createDataChannel(name, {
      ordered: els.channelOrdered.value === 'true',
      maxRetransmits: els.channelMaxRetransmits.value ? parseInt(els.channelMaxRetransmits.value) : null
    });
  }

  function setupDataChannel(channel) {
    channel.binaryType = 'arraybuffer';
    state.dataChannels[channel.label] = channel;

    channel.onopen = () => {
      logger.success(`Data channel opened: ${channel.label}`);
      if (!state.activeDataChannel) state.activeDataChannel = channel;
      updateStatusIndicators();
      updateChannelsList();
      processPendingMessages();
    };

    channel.onclose = () => {
      logger.warning(`Data channel closed: ${channel.label}`);
      updateStatusIndicators();
      updateChannelsList();
    };

    channel.onmessage = (e) => {
      const size = utils.getMessageSize(e.data);
      state.bytesReceived += size;

      if (typeof e.data === 'string') {
        let msg;
        try { msg = JSON.parse(e.data); } catch { msg = e.data; }

        if (msg.type === 'file-info') {
          state.receivedFileChunks.set(msg.id, { chunks: [], ...msg });
        } else if (msg.type === 'file-complete') {
          // handled by chunk logic
        } else {
          messageInspector.addMessage(msg, 'incoming', e.data);
        }
      } else if (e.data instanceof ArrayBuffer) {
        messageInspector.addMessage(e.data, 'incoming', e.data);
      }

      updateStatsDisplay();
    };
  }

  function createDataChannel(name, options = {}) {
    if (!state.peerConnection) {
      logger.error('Peer connection not ready');
      return null;
    }
    try {
      const channel = state.peerConnection.createDataChannel(name, options);
      setupDataChannel(channel);
      logger.success(`Created data channel: ${name}`);
      return channel;
    } catch (e) {
      logger.error(`Failed to create channel: ${e.message}`);
      return null;
    }
  }

  async function connect() {
    if (state.connected) return;
    logger.info('Connecting...');
    state.ws = new WebSocket(state.signaling.url);
    state.ws.binaryType = 'arraybuffer';

    state.ws.onopen = () => {
      logger.success('WebSocket connected');
      state.connected = true;
      createPeerConnection();
      updateUIConnectionState();
      startStatsCollection();
    };

    state.ws.onmessage = handleSignalingMessage;
    state.ws.onclose = () => {
      logger.warning('WebSocket disconnected');
      state.connected = false;
      if (state.autoReconnect) setTimeout(connect, 3000);
      updateUIConnectionState();
    };
    state.ws.onerror = () => logger.error('WebSocket error');
  }

  function disconnect() {
    if (state.ws) state.ws.close();
    if (state.peerConnection) state.peerConnection.close();
    state.peerConnection = null;
    state.dataChannels = {};
    state.activeDataChannel = null;
    state.connected = false;
    stopStatsCollection();
    updateUIConnectionState();
    logger.info('Disconnected');
  }

  async function handleSignalingMessage(event) {
    let msg;
    try {
      msg = typeof event.data === 'string' 
        ? JSON.parse(event.data) 
        : JSON.parse(await event.data.text());
    } catch (e) { return; }

    messageInspector.addMessage(msg, 'incoming', event.data);

    if (msg.type === 'offer') {
      if (!state.peerConnection) createPeerConnection();
      await state.peerConnection.setRemoteDescription(msg);
      const answer = await state.peerConnection.createAnswer();
      await state.peerConnection.setLocalDescription(answer);
      sendSignalingMessage(state.peerConnection.localDescription);
    } else if (msg.type === 'answer') {
      await state.peerConnection.setRemoteDescription(msg);
    } else if (msg.type === 'candidate') {
      if (state.peerConnection.remoteDescription) {
        await state.peerConnection.addIceCandidate(msg.candidate);
      } else {
        state.iceCandidatesBuffer.push(msg.candidate);
      }
    }
  }

  function sendSignalingMessage(message) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    const data = state.signaling.protocol === 'json' 
      ? JSON.stringify(message) 
      : new TextEncoder().encode(JSON.stringify(message)).buffer;
    state.ws.send(data);
    state.bytesSent += utils.getMessageSize(data);
    messageInspector.addMessage(message, 'outgoing', data);
    updateStatsDisplay();
  }

  function sendMessage(message, queue = true) {
    if (!state.activeDataChannel || state.activeDataChannel.readyState !== 'open') {
      if (queue) state.messageQueue.push(message);
      return false;
    }
    try {
      state.activeDataChannel.send(message);
      const size = utils.getMessageSize(message);
      state.bytesSent += size;
      messageInspector.addMessage(message, 'outgoing', message);
      updateStatsDisplay();
      return true;
    } catch (e) {
      if (queue) state.messageQueue.push(message);
      return false;
    }
  }

  function processPendingMessages() {
    while (state.messageQueue.length && state.activeDataChannel?.readyState === 'open') {
      sendMessage(state.messageQueue.shift(), false);
    }
  }

  // Stats Collection
  async function collectStats() {
    if (!state.peerConnection) return;
    const stats = await state.peerConnection.getStats();
    let rx = 0, tx = 0, rtt = 0;
    stats.forEach(r => {
      if (r.type === 'inbound-rtp') rx += r.bytesReceived || 0;
      if (r.type === 'outbound-rtp') tx += r.bytesSent || 0;
      if (r.type === 'candidate-pair' && r.state === 'succeeded') rtt = Math.round((r.currentRoundTripTime || 0) * 1000);
    });
    state.bytesReceived = rx;
    state.bytesSent = tx;
    state.roundTripTime = rtt;
    updateStatsDisplay();
    if (bandwidthChart) bandwidthChart.update();
  }

  function startStatsCollection() {
    if (state.statsInterval) clearInterval(state.statsInterval);
    state.statsInterval = setInterval(collectStats, 1000);
  }

  function stopStatsCollection() {
    if (state.statsInterval) clearInterval(state.statsInterval);
    state.statsInterval = null;
  }

  function updateStatsDisplay() {
    els.bytesReceived.textContent = `Received: ${utils.formatBytes(state.bytesReceived)}`;
    els.bytesSent.textContent = `Sent: ${utils.formatBytes(state.bytesSent)}`;
    els.rtt.textContent = `RTT: ${state.roundTripTime} ms`;
  }

  function updateStatusIndicators() {
    els.wsStatus.classList.toggle('connected', !!(state.ws && state.ws.readyState === WebSocket.OPEN));
    els.peerStatus.classList.toggle('connected', !!(state.peerConnection && state.peerConnection.connectionState === 'connected'));
    els.channelStatus.classList.toggle('connected', !!(state.activeDataChannel && state.activeDataChannel.readyState === 'open'));
  }

  function updateUIConnectionState() {
    els.connectionBtnText.textContent = state.connected ? 'Disconnect' : 'Connect';
    els.connectionBtnIcon.textContent = state.connected ? '??' : '??';
    updateStatusIndicators();
  }

  function updateChannelsList() {
    // Stub - you can expand this later if needed
    els.channelsList.innerHTML = '<div class="no-events">Channels managed automatically</div>';
  }

  function getStateEventType(s) {
    if (['connected', 'completed'].includes(s)) return 'success';
    if (['failed', 'disconnected', 'closed'].includes(s)) return 'error';
    if (s === 'checking') return 'info';
    return 'warning';
  }

  // Timeline
  const timeline = {
    addEvent: (title, details, type = 'info') => {
      const clone = templates.timelineEvent.content.cloneNode(true);
      const ev = clone.querySelector('.timeline-event');
      ev.classList.add(type);
      ev.querySelector('.timeline-time').textContent = utils.formatTimestamp(Date.now());
      ev.querySelector('.timeline-title').textContent = title;
      ev.querySelector('.timeline-details').textContent = details || '';
      els.timeline.appendChild(ev);
    },
    clear: () => {
      els.timeline.innerHTML = '<div class="no-events">No connection events yet</div>';
    }
  };

  // Message Inspector
  const messageInspector = {
    addMessage: (msg, direction, raw) => {
      const clone = templates.messageDetail.content.cloneNode(true);
      const detail = clone.querySelector('.message-detail');
      detail.querySelector('.message-detail-type').textContent = direction === 'incoming' ? '?? Received' : '?? Sent';
      detail.querySelector('.message-detail-time').textContent = utils.formatTimestamp(Date.now());
      detail.querySelector('.message-detail-size').textContent = `Size: ${utils.formatBytes(utils.getMessageSize(raw))}`;
      detail.querySelector('.message-detail-content').textContent = typeof raw === 'string' ? utils.truncate(raw, 500) : '[Binary Data]';
      els.messageInspector.appendChild(detail);
      els.messageInspector.scrollTop = els.messageInspector.scrollHeight;
    },
    clear: () => {
      els.messageInspector.innerHTML = '<div class="no-events">No messages to inspect</div>';
    }
  };

  // ==================== EVENT LISTENERS ====================
  function initEventListeners() {
    // Connection
    els.connectionBtn.addEventListener('click', () => state.connected ? disconnect() : connect());

    // Theme
    els.themeToggle.addEventListener('click', () => {
      document.body.classList.toggle('light-theme');
      els.themeIcon.textContent = document.body.classList.contains('light-theme') ? '??' : '??';
    });

    // Messaging
    const sendMsg = () => {
      const text = els.messageInput.value.trim();
      if (text) {
        sendMessage(text);
        els.messageInput.value = '';
      }
    };
    els.sendBtn.addEventListener('click', sendMsg);
    els.messageInput.addEventListener('keypress', e => e.key === 'Enter' && sendMsg());

    // File Transfer
    els.fileDrop.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', e => {
      if (e.target.files[0]) sendFile(e.target.files[0]);
      e.target.value = '';
    });
    els.fileDrop.addEventListener('dragover', e => { e.preventDefault(); els.fileDrop.classList.add('dragging'); });
    els.fileDrop.addEventListener('dragleave', () => els.fileDrop.classList.remove('dragging'));
    els.fileDrop.addEventListener('drop', e => {
      e.preventDefault();
      els.fileDrop.classList.remove('dragging');
      if (e.dataTransfer.files[0]) sendFile(e.dataTransfer.files[0]);
    });

    // Templates
    els.templateBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.template;
        if (state.templates[key]) els.templateEditor.value = state.templates[key];
      });
    });
    els.sendTemplateBtn.addEventListener('click', () => {
      const text = els.templateEditor.value.trim();
      if (text) sendMessage(text);
    });

    // Console
    els.consoleInput.addEventListener('keypress', e => {
      if (e.key === 'Enter' && els.consoleInput.value.trim()) {
        const cmd = els.consoleInput.value.trim();
        // Simple echo for now - you can expand with consoleCommands object
        const entry = document.createElement('div');
        entry.className = 'log-entry';
        entry.innerHTML = `<span class="log-timestamp">${utils.formatTimestamp(Date.now())}</span><span class="log-message" style="color:var(--accent);">> ${cmd}</span>`;
        els.consoleOutput.appendChild(entry);
        els.consoleOutput.scrollTop = els.consoleOutput.scrollHeight;
        els.consoleInput.value = '';
      }
    });

    // Config buttons
    els.saveConfigBtn.addEventListener('click', () => {
      const config = {
        iceServers: getIceServersFromUI(),
        signaling: { url: els.signalingUrl.value, protocol: els.signalingProtocol.value },
        autoReconnect: els.autoReconnect.value === 'true'
      };
      utils.download(`webrtc-config-${new Date().toISOString()}.json`, JSON.stringify(config, null, 2), 'application/json');
      logger.success('Configuration saved');
    });

    els.loadConfigBtn.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json';
      input.onchange = ev => {
        const file = ev.target.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = e => {
            try {
              const cfg = JSON.parse(e.target.result);
              // Apply logic can be expanded
              logger.success('Configuration loaded');
            } catch (err) {
              logger.error('Invalid config file');
            }
          };
          reader.readAsText(file);
        }
      };
      input.click();
    });

    els.fetchIceConfigBtn.addEventListener('click', fetchIceConfig);
    els.addIceServerBtn.addEventListener('click', () => {
      const clone = templates.iceServer.content.cloneNode(true);
      els.iceServersList.appendChild(clone);
    });

    // Remove ICE server
    els.iceServersList.addEventListener('click', e => {
      if (e.target.classList.contains('remove-ice')) {
        e.target.closest('.form-group').remove();
      }
    });

    els.applyIceConfigBtn.addEventListener('click', () => {
      logger.info('ICE configuration applied (reconnect to use new servers)');
    });

    els.clearLogBtn.addEventListener('click', logger.clear);
    els.exportLogBtn.addEventListener('click', logger.export);
    els.clearTimelineBtn.addEventListener('click', timeline.clear);
    els.clearInspectorBtn.addEventListener('click', messageInspector.clear);

    // Tab switching
    els.tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        els.tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        els.tabContents.forEach(c => c.classList.toggle('active', c.id === tab.dataset.tab));
      });
    });
  }

  function init() {
    els.signalingUrl.value = state.signaling.url;
    initCharts();
    initEventListeners();
    updateFileList();
    logger.info('Advanced WebRTC Debugger initialized');
    timeline.addEvent('Application Started', 'Ready for testing', 'info');
  }

  window.addEventListener('DOMContentLoaded', init);

  return { init, logger, utils, sendFile, fetchIceConfig };
})();