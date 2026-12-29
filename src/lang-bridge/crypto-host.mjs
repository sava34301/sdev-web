// What `lang/stdlib/v2/crypt.sdev` asks of the program that runs a virtual machine:
//
//   "sdev:random:<n>"   n random bytes, good enough for keys
//   "sdev:time"         the time: seconds since 1970 began
//   "sdev:slow:<what> <a> <b> <c> <d> <size> <length of the password> <password><salt>"
//                       a password hash, which Node makes many times faster than the VM:
//                         argon2id  a KiB of memory, b passes, c lanes
//                         scrypt    a cost, b width, c lanes
//                         pbkdf2    a hash (2 SHA-1, 3 SHA-256, 4 SHA-384, 5 SHA-512), b rounds
//
// An empty answer means "not here": the program then stops (random) or does the work itself.

const RANDOM = new TextEncoder().encode('sdev:random:');
const SLOW = new TextEncoder().encode('sdev:slow:');
const TIME = new TextEncoder().encode('sdev:time');
const NONE = new Uint8Array(0);
const HASHES = { 2: 'sha1', 3: 'sha256', 4: 'sha384', 5: 'sha512' };

const starts = (path, with_) => path.length > with_.length && with_.every((b, i) => path[i] === b);

/** the answer to such a request, or null when `path` (bytes) is something else */
export function answerCrypto(path) {
  if (starts(path, RANDOM)) return random(Number(new TextDecoder().decode(path.slice(RANDOM.length))));
  if (starts(path, SLOW)) return slow(path.slice(SLOW.length));
  if (path.length === TIME.length && TIME.every((b, i) => path[i] === b)) return new TextEncoder().encode(String(Math.floor(Date.now() / 1000)));
  return null;
}

function random(n) {
  if (!Number.isInteger(n) || n < 1 || n > 65536 || !globalThis.crypto?.getRandomValues) return NONE;
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

function slow(request) {
  const crypto = globalThis.process?.getBuiltinModule?.('node:crypto');
  if (!crypto) return NONE;
  const words = [];
  let at = 0;
  while (words.length < 7) {
    const end = request.indexOf(32, at);
    if (end < 0) return NONE;
    words.push(new TextDecoder().decode(request.slice(at, end)));
    at = end + 1;
  }
  const [a, b, c, , size, long] = words.slice(1).map(Number);
  const password = request.slice(at, at + long);
  const salt = request.slice(at + long);
  try {
    if (words[0] === 'argon2id') {
      if (!crypto.argon2Sync) return NONE;
      return new Uint8Array(crypto.argon2Sync('argon2id', { message: password, nonce: salt, memory: a, passes: b, parallelism: c, tagLength: size }));
    }
    if (words[0] === 'scrypt') return new Uint8Array(crypto.scryptSync(password, salt, size, { N: a, r: b, p: c, maxmem: 256 * b * (a + c) + 65536 }));
    if (words[0] === 'pbkdf2' && HASHES[a]) return new Uint8Array(crypto.pbkdf2Sync(password, salt, b, size, HASHES[a]));
  } catch { /* settings Node does not take */ }
  return NONE;
}
