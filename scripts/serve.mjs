#!/usr/bin/env node
// Serves site/ under the same sub-path GitHub Pages uses (/lowtide/), so relative URLs are tested as deployed.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../site/', import.meta.url))
const PREFIX = process.env.BASE_PATH ?? '/lowtide/'
const PORT = Number(process.env.PORT ?? 8080)
// Without a key (no local site/data/ yet), data files come from the published site, so the app runs from a clone.
const LIVE = process.env.LIVE_DATA ?? 'https://vladimirradev.github.io/lowtide/'
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://local').pathname
  if (!path.startsWith(PREFIX)) { res.writeHead(302, { location: PREFIX }); return res.end() }
  const rel = decodeURIComponent(path.slice(PREFIX.length)).replace(/(^|\/)$/, '$1index.html')
  const file = normalize(join(ROOT, rel))
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end() }
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    res.end(body)
  } catch {
    const live = rel.startsWith('data/') && LIVE ? await fetch(new URL(rel, LIVE)).catch(() => null) : null
    if (live?.ok) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); return res.end(Buffer.from(await live.arrayBuffer())) }
    res.writeHead(404); res.end('not found')
  }
}).listen(PORT, () => console.log(`serving site/ at http://localhost:${PORT}${PREFIX}`))
