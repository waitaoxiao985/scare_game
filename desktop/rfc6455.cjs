'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB hard ceiling per frame / fragmented message
const MAX_HTTP_BODY_BYTES = 64 * 1024;
const MAX_CONTROL_FRAME_BYTES = 125;

const OPCODE_CONTINUATION = 0x0;
const OPCODE_TEXT = 0x1;
const OPCODE_BINARY = 0x2;
const OPCODE_CLOSE = 0x8;
const OPCODE_PING = 0x9;
const OPCODE_PONG = 0xa;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function computeAcceptKey(secWebSocketKey) {
  return crypto
    .createHash('sha1')
    .update(String(secWebSocketKey).trim() + WS_MAGIC_GUID, 'latin1')
    .digest('base64');
}

function encodeFrame(opcode, payload, maskKey = null) {
  const data = Buffer.isBuffer(payload)
    ? payload
    : Buffer.from(payload == null ? '' : String(payload), 'utf8');
  const len = data.length;
  const maskedBit = maskKey ? 0x80 : 0x00;

  let header;
  if (len <= 125) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = maskedBit | len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = maskedBit | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = maskedBit | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  if (!maskKey) {
    return len === 0 ? header : Buffer.concat([header, data]);
  }

  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i += 1) {
    out[i] = data[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, maskKey, out]);
}

function encodeCloseFrame(code = 1000, reason = '') {
  const reasonBuf = reason ? Buffer.from(String(reason), 'utf8').subarray(0, 123) : Buffer.alloc(0);
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code & 0xffff, 0);
  if (reasonBuf.length > 0) reasonBuf.copy(payload, 2);
  return encodeFrame(OPCODE_CLOSE, payload);
}

class WsProtocolError extends Error {
  constructor(message, closeCode = 1002) {
    super(message);
    this.name = 'WsProtocolError';
    this.closeCode = closeCode;
  }
}

class FrameParser {
  constructor(options = {}) {
    this.maxPayloadBytes = options.maxPayloadBytes || MAX_PAYLOAD_BYTES;
    this.requireMask = options.requireMask !== false;
    this.buffer = Buffer.alloc(0);
    this.fragOpcode = null;
    this.fragChunks = [];
    this.fragBytes = 0;
  }

  /**
   * Append raw socket chunk and return array of decoded logical messages.
   * Throws WsProtocolError on malformed frames or payloads > maxPayloadBytes.
   */
  push(chunk) {
    if (chunk && chunk.length > 0) {
      this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
    }
    const messages = [];

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];

      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;

      if (rsv !== 0) {
        throw new WsProtocolError('Unsupported RSV bits set', 1002);
      }
      if (this.requireMask && !masked) {
        throw new WsProtocolError('Client frame must be masked', 1002);
      }

      const isControl = (opcode & 0x08) !== 0;
      if (isControl && !fin) {
        throw new WsProtocolError('Control frames must not be fragmented', 1002);
      }

      let offset = 2;
      if (payloadLen === 126) {
        if (this.buffer.length < 4) break;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) break;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(this.maxPayloadBytes)) {
          throw new WsProtocolError(`Payload exceeds ${this.maxPayloadBytes} bytes`, 1009);
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (isControl && payloadLen > MAX_CONTROL_FRAME_BYTES) {
        throw new WsProtocolError('Control frame payload exceeds 125 bytes', 1002);
      }
      if (payloadLen > this.maxPayloadBytes) {
        throw new WsProtocolError(`Payload exceeds ${this.maxPayloadBytes} bytes`, 1009);
      }

      const maskLen = masked ? 4 : 0;
      const totalFrameLen = offset + maskLen + payloadLen;
      if (this.buffer.length < totalFrameLen) break;

      const mask = masked ? this.buffer.subarray(offset, offset + 4) : null;
      const rawPayload = this.buffer.subarray(offset + maskLen, totalFrameLen);
      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = rawPayload[i] ^ mask[i & 3];
        }
      } else {
        rawPayload.copy(payload);
      }

      this.buffer = totalFrameLen === this.buffer.length
        ? Buffer.alloc(0)
        : this.buffer.subarray(totalFrameLen);

      if (opcode === OPCODE_PING) {
        messages.push({ type: 'ping', data: payload });
        continue;
      }
      if (opcode === OPCODE_PONG) {
        messages.push({ type: 'pong', data: payload });
        continue;
      }
      if (opcode === OPCODE_CLOSE) {
        let code = 1005;
        let reason = '';
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          reason = payload.subarray(2).toString('utf8');
        }
        messages.push({ type: 'close', code, reason });
        continue;
      }

      if (opcode === OPCODE_CONTINUATION) {
        if (this.fragOpcode === null) {
          throw new WsProtocolError('Unexpected continuation frame', 1002);
        }
        this.fragBytes += payload.length;
        if (this.fragBytes > this.maxPayloadBytes) {
          throw new WsProtocolError(`Fragmented message exceeds ${this.maxPayloadBytes} bytes`, 1009);
        }
        this.fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragChunks, this.fragBytes);
          const finalOpcode = this.fragOpcode;
          this.fragOpcode = null;
          this.fragChunks = [];
          this.fragBytes = 0;
          if (finalOpcode === OPCODE_TEXT) {
            messages.push({ type: 'text', data: full.toString('utf8') });
          } else {
            messages.push({ type: 'binary', data: full });
          }
        }
        continue;
      }

      if (opcode === OPCODE_TEXT || opcode === OPCODE_BINARY) {
        if (this.fragOpcode !== null) {
          throw new WsProtocolError('New data frame started before previous fragmentation finished', 1002);
        }
        if (fin) {
          if (opcode === OPCODE_TEXT) {
            messages.push({ type: 'text', data: payload.toString('utf8') });
          } else {
            messages.push({ type: 'binary', data: payload });
          }
        } else {
          this.fragOpcode = opcode;
          this.fragChunks = [payload];
          this.fragBytes = payload.length;
        }
        continue;
      }

      throw new WsProtocolError(`Unsupported opcode ${opcode}`, 1003);
    }

    return messages;
  }
}

class WsConnection extends EventEmitter {
  constructor(socket, req, options = {}) {
    super();
    this.id = crypto.randomUUID();
    this.socket = socket;
    this.req = req;
    this.url = req ? req.url || '/' : '/';
    this.headers = req ? req.headers || {} : {};
    this.remoteAddress = socket.remoteAddress || '';
    this.isOpen = true;
    this.isAlive = true;
    this.closeSent = false;
    this.maxPayloadBytes = options.maxPayloadBytes || MAX_PAYLOAD_BYTES;
    this.maxBufferedBytes = options.maxBufferedBytes || 2 * 1024 * 1024;
    this.parser = new FrameParser({
      maxPayloadBytes: this.maxPayloadBytes,
      requireMask: options.requireMask !== false,
    });

    socket.on('data', (chunk) => this._handleChunk(chunk));
    socket.on('error', (err) => {
      if (this.listenerCount('error') > 0) {
        this.emit('error', err);
      }
    });
    socket.on('close', () => {
      if (!this.isOpen) return;
      this.isOpen = false;
      this.emit('close', 1006, 'Socket closed');
    });
  }

  _handleChunk(chunk) {
    if (!this.isOpen) return;
    let messages;
    try {
      messages = this.parser.push(chunk);
    } catch (err) {
      const code = err && typeof err.closeCode === 'number' ? err.closeCode : 1002;
      this.close(code, err ? err.message : 'Protocol error');
      return;
    }

    for (const msg of messages) {
      if (!this.isOpen) break;
      if (msg.type === 'ping') {
        this.pong(msg.data);
        this.emit('ping', msg.data);
      } else if (msg.type === 'pong') {
        this.isAlive = true;
        this.emit('pong', msg.data);
      } else if (msg.type === 'close') {
        if (!this.closeSent && this.socket.writable && !this.socket.destroyed) {
          this.closeSent = true;
          this.socket.write(encodeCloseFrame(msg.code === 1005 ? 1000 : msg.code, msg.reason));
        }
        this.isOpen = false;
        this.socket.end();
        this.emit('close', msg.code, msg.reason);
      } else if (msg.type === 'text') {
        this.emit('message', msg.data);
      } else if (msg.type === 'binary') {
        this.emit('binary', msg.data);
      }
    }
  }

  _writeFrame(frame, dropIfBuffered = false) {
    if (!this.isOpen || !this.socket.writable || this.socket.destroyed) return false;
    if (dropIfBuffered && this.socket.writableLength > this.maxBufferedBytes) {
      return false;
    }
    try {
      this.socket.write(frame);
      return true;
    } catch {
      return false;
    }
  }

  sendText(text, dropIfBuffered = false) {
    return this._writeFrame(encodeFrame(OPCODE_TEXT, text), dropIfBuffered);
  }

  sendJson(obj, dropIfBuffered = false) {
    return this.sendText(JSON.stringify(obj), dropIfBuffered);
  }

  sendBinary(buffer, dropIfBuffered = false) {
    return this._writeFrame(encodeFrame(OPCODE_BINARY, buffer), dropIfBuffered);
  }

  ping(payload = Buffer.alloc(0)) {
    return this._writeFrame(encodeFrame(OPCODE_PING, payload));
  }

  pong(payload = Buffer.alloc(0)) {
    return this._writeFrame(encodeFrame(OPCODE_PONG, payload));
  }

  close(code = 1000, reason = '') {
    if (!this.isOpen && this.closeSent) return;
    const wasOpen = this.isOpen;
    this.isOpen = false;
    if (!this.closeSent && this.socket.writable && !this.socket.destroyed) {
      this.closeSent = true;
      try {
        this.socket.end(encodeCloseFrame(code, reason));
      } catch {
        this.socket.destroy();
      }
    } else {
      this.socket.destroy();
    }
    if (wasOpen) {
      this.emit('close', code, reason);
    }
  }

  terminate() {
    const wasOpen = this.isOpen;
    this.isOpen = false;
    this.closeSent = true;
    this.socket.destroy();
    if (wasOpen) {
      this.emit('close', 1006, 'Terminated');
    }
  }
}

function writeJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_HTTP_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error(`Request body exceeds ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function rejectUpgrade(socket, statusCode, message) {
  const body = message || http.STATUS_CODES[statusCode] || 'Bad Request';
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${http.STATUS_CODES[statusCode] || 'Error'}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n` +
      `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n` +
      `Connection: close\r\n\r\n${body}`
    );
  } finally {
    socket.destroy();
  }
}

function createWsHttpServer(options = {}) {
  const clients = new Set();
  const maxPayloadBytes = options.maxPayloadBytes || MAX_PAYLOAD_BYTES;
  const pingIntervalMs = options.pingIntervalMs ?? 20000;
  const requireMask = options.requireMask !== false;

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    } catch {
      pathname = '/';
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    if (method === 'GET' && pathname === '/health') {
      const extra = typeof options.onHealth === 'function' ? options.onHealth() : {};
      writeJson(res, 200, {
        ok: true,
        clients: clients.size,
        timestamp: Date.now(),
        ...extra,
      });
      return;
    }

    if (method === 'POST' && pathname === '/verify-llm') {
      if (typeof options.onVerifyLlm !== 'function') {
        writeJson(res, 501, { ok: false, error: 'LLM verification handler not configured' });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        writeJson(res, 400, { ok: false, error: err ? err.message : 'Invalid JSON' });
        return;
      }
      try {
        const result = await options.onVerifyLlm(body);
        const status = result && result.ok ? 200 : (result && result.statusCode) || 502;
        writeJson(res, status, result || { ok: false, error: 'Empty verify result' });
      } catch (err) {
        writeJson(res, 500, { ok: false, error: err ? err.message : 'Internal verification error' });
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: 'Not found' });
  });

  server.on('upgrade', (req, socket, head) => {
    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    const connectionHeader = String(req.headers.connection || '').toLowerCase();
    const wsKey = req.headers['sec-websocket-key'];
    const wsVersion = req.headers['sec-websocket-version'];

    if (
      upgradeHeader !== 'websocket' ||
      !connectionHeader.includes('upgrade') ||
      typeof wsKey !== 'string' ||
      wsKey.trim().length === 0 ||
      String(wsVersion) !== '13'
    ) {
      rejectUpgrade(socket, 400, 'Invalid WebSocket upgrade headers');
      return;
    }

    const acceptKey = computeAcceptKey(wsKey);
    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ].join('\r\n');

    socket.setNoDelay(true);
    socket.write(responseHeaders);

    const conn = new WsConnection(socket, req, { maxPayloadBytes, requireMask });
    clients.add(conn);
    conn.on('close', () => {
      clients.delete(conn);
    });

    if (typeof options.onConnection === 'function') {
      options.onConnection(conn, req);
    }

    if (head && head.length > 0) {
      conn._handleChunk(head);
    }
  });

  let pingTimer = null;
  if (pingIntervalMs > 0) {
    pingTimer = setInterval(() => {
      for (const conn of clients) {
        if (!conn.isOpen) {
          clients.delete(conn);
          continue;
        }
        if (!conn.isAlive) {
          conn.terminate();
          clients.delete(conn);
          continue;
        }
        conn.isAlive = false;
        conn.ping();
      }
    }, pingIntervalMs);
    if (typeof pingTimer.unref === 'function') pingTimer.unref();
  }

  function broadcastText(text, dropIfBuffered = false) {
    for (const conn of clients) {
      conn.sendText(text, dropIfBuffered);
    }
  }

  function broadcastJson(obj, dropIfBuffered = false) {
    const serialized = JSON.stringify(obj);
    broadcastText(serialized, dropIfBuffered);
  }

  function listen(port = 4040, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  function getPort() {
    const addr = server.address();
    return typeof addr === 'object' && addr ? addr.port : 0;
  }

  function close() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    for (const conn of Array.from(clients)) {
      conn.close(1001, 'Server shutting down');
    }
    clients.clear();
    return new Promise((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }

  return {
    server,
    clients,
    broadcastText,
    broadcastJson,
    listen,
    close,
    getPort,
  };
}

module.exports = {
  WS_MAGIC_GUID,
  MAX_PAYLOAD_BYTES,
  OPCODE_CONTINUATION,
  OPCODE_TEXT,
  OPCODE_BINARY,
  OPCODE_CLOSE,
  OPCODE_PING,
  OPCODE_PONG,
  computeAcceptKey,
  encodeFrame,
  encodeCloseFrame,
  WsProtocolError,
  FrameParser,
  WsConnection,
  createWsHttpServer,
};
