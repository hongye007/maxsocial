import net from 'node:net';

const ports = [
  ['web', Number(process.env.WEB_PORT ?? 3000)],
  ['api', Number(process.env.API_PORT ?? 4000)],
  ['worker-health', Number(process.env.WORKER_HEALTH_PORT ?? 4100)],
  ['postgres', Number(process.env.POSTGRES_PORT ?? 55432)],
  ['redis', Number(process.env.REDIS_PORT ?? 56379)]
];

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });

    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });

    socket.once('error', () => {
      resolve(false);
    });

    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

const occupied = [];

for (const [name, port] of ports) {
  const open = await isPortOpen(port);
  const status = open ? 'occupied' : 'available';
  console.log(`${name.padEnd(14)} ${String(port).padEnd(6)} ${status}`);
  if (open) {
    occupied.push([name, port]);
  }
}

if (occupied.length > 0) {
  console.error('\nPort conflict detected. Change the matching value in .env before starting services.');
  process.exit(1);
}
