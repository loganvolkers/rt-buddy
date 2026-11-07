/**
 * A local stand-in for OpenTimestamps calendars, for black-box tests and CI.
 * Speaks the real calendar protocol. Not part of the rtb CLI.
 *
 *   node dist/fake-calendar.cjs --port 7777
 *   -> calendars at http://127.0.0.1:7777/a and http://127.0.0.1:7777/b
 *   POST /__mine     put pending commitments into a new fake Bitcoin block
 *   GET  /__requests JSON log of every request (method, url, body length)
 */
import { createServer } from 'node:http';
import { FakeCalendarNetwork } from '@rt-buddy/core';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : fallback;
};
const port = Number(arg('port', '7777'));
const base = `http://127.0.0.1:${port}`;
const net = new FakeCalendarNetwork([`${base}/a`, `${base}/b`]);

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (req.url === '/__mine' && req.method === 'POST') {
    res.end(JSON.stringify({ height: net.mine() }));
    return;
  }
  if (req.url === '/__requests') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(net.requests.map((r) => ({ method: r.method, url: r.url, bodyLength: r.body?.length ?? 0 }))));
    return;
  }
  try {
    const r = await net.fetch(`${base}${req.url}`, {
      method: req.method as 'GET' | 'POST',
      headers: {},
      ...(chunks.length ? { body: new Uint8Array(Buffer.concat(chunks)) } : {}),
    });
    res.writeHead(r.status);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(404);
    res.end(String(e));
  }
});
server.listen(port, '127.0.0.1', () => console.log(`fake calendars: ${base}/a ${base}/b`));
