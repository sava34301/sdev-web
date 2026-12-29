// Tests that talk to themselves need 127.0.0.1. Some containers, and WSL when its
// network fell back to another mode, refuse that; a private network of our own works.
import net from 'node:net';
import { spawnSync } from 'node:child_process';

const answers = () => new Promise((ok) => {
  const s = net.createServer((c) => c.end());
  s.on('error', () => ok(false));
  s.listen(0, '127.0.0.1', () => {
    const c = net.connect(s.address().port, '127.0.0.1');
    c.on('connect', () => { c.destroy(); s.close(); ok(true); });
    c.on('error', () => { s.close(); ok(false); });
  });
});

/** Goes on when 127.0.0.1 works, and otherwise runs this script again where it does. */
export async function ownNetwork() {
  if (process.platform !== 'linux' || process.env.SDEV_OWN_NETWORK || await answers()) return;
  const r = spawnSync('unshare', ['-rn', 'sh', '-c', 'ip link set lo up; exec "$@"', 'sh', process.execPath, ...process.argv.slice(1)],
    { stdio: 'inherit', env: { ...process.env, SDEV_OWN_NETWORK: '1' } });
  process.exit(r.status ?? 1);
}
