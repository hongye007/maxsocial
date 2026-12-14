import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import test from 'node:test';
import { assertAvailablePorts } from './local-ports.mjs';
for (const host of ['127.0.0.1', '::1']) {
  test(`startup rejects existing listener on ${host}`, async () => {
    const server = createServer(socket => socket.destroy());
    await new Promise((accept, reject) => { server.once('error', reject); server.listen(0, host, accept); });
    const port = server.address().port;
    try { await assert.rejects(assertAvailablePorts([port]), /occupied/); }
    finally { await new Promise(accept => server.close(accept)); }
    await assertAvailablePorts([port]);
  });
}
test('duplicate service ports are rejected', async () => { await assert.rejects(assertAvailablePorts([3000, 3000]), /distinct/); });
