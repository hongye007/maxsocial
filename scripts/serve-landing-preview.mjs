import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = '/Users/admin/Documents/SourceHub/CommonHub/MaxSocial/prototypes/maxsocial-landing';
const port = Number(process.env.PORT || 3090);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
    if (rel.split(/[/\\]/).includes('..')) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const file = join(root, rel === '' ? 'index.html' : rel);
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log('landing preview on http://127.0.0.1:' + port));
