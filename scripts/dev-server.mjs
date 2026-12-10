/**
 * Zero-dependency local static HTTP server for previewing GitHub Pages locally.
 * Usage:
 *   `npm run serve` (defaults to http://127.0.0.1:4173)
 *   `npm start` or `node scripts/dev-server.mjs --open` (also opens the browser)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASE_PORT = Number(process.env.PORT || 4173);
const SHOULD_OPEN = process.argv.includes('--open');
const MAX_PORT_TRIES = 10;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

/**
 * Opens the local server URL in the OS default browser without blocking exit.
 * @param {string} url
 */
function openInBrowser(url) {
  let cmd;
  let args;
  if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }

  const child = spawn(cmd, args, {
    stdio: 'ignore',
    detached: true
  });
  child.on('error', () => {
    // Ignore browser launch errors; URL is printed in console.
  });
  child.unref();
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let relPath = decodeURIComponent(urlObj.pathname);
  if (relPath === '/') relPath = '/index.html';

  const safePath = path.normalize(path.join(ROOT, relPath));
  if (!safePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
});

let attempt = 0;

function listenOnPort(port) {
  server.listen(port, '127.0.0.1');
}

server.on('listening', () => {
  const addr = server.address();
  const activePort = typeof addr === 'object' && addr ? addr.port : BASE_PORT;
  const url = `http://127.0.0.1:${activePort}`;
  console.log(`CodeReader Studio is running at ${url}`);
  console.log('Press Ctrl+C (or close this window) to stop the server.');
  if (SHOULD_OPEN) {
    openInBrowser(url);
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE' && attempt < MAX_PORT_TRIES) {
    attempt += 1;
    listenOnPort(BASE_PORT + attempt);
    return;
  }
  console.error('Failed to start static server:', err);
  process.exit(1);
});

listenOnPort(BASE_PORT);
