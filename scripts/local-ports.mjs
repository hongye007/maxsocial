import { createConnection, createServer } from 'node:net';

function acceptsConnections(port, host) {
  return new Promise(resolve => {
    const socket = createConnection({ port, host });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => { socket.destroy(); resolve(false); });
    socket.setTimeout(1000, () => { socket.destroy(); resolve(true); });
  });
}
export async function assertAvailablePorts(ports) {
  if (new Set(ports).size !== ports.length) throw new Error('API and Web need distinct ports.');
  for (const port of ports) {
    if (await acceptsConnections(port, '127.0.0.1') || await acceptsConnections(port, '::1')) throw new Error(`Port ${port} is occupied; update the local configuration before startup.`);
    const probe = createServer();
    await new Promise((accept, reject) => { probe.once('error', () => reject(new Error(`Port ${port} is occupied; update the local configuration before startup.`))); probe.listen(port, accept); });
    await new Promise(accept => probe.close(accept));
  }
}
