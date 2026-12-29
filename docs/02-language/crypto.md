# Crypto in sdev v2

Hashes, encryption, signatures, passwords, tokens, and random numbers that nobody can
guess. Everything is written in sdev, so it works the same under `sdev run`, in native
programs, in a web page and on `sdev-vm`.

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set key to new_key()
set hidden to seal(key, "meet me at noon")       # unreadable without the key
say unseal(key, hidden)?                         # meet me at noon

say to_hex(sha256("abc"))
```

> **Before you trust it.** Nobody outside this project has examined this code. It gives
> the same answers as OpenSSL in every test (see [How it was tested](#how-it-was-tested)),
> but right answers are not the same as a review. For money, health or many people's
> data, use a library that experts have looked at, and keep sdev for the rest.

## What to use for what

| You want to | Use | Not |
|---|---|---|
| keep passwords | `hash_password`, `check_password` | `sha256(password)`: far too quick to guess |
| hide a text and notice changes | `seal`, `unseal` | a hash, base64 |
| make a key, a token, a code | `new_key()`, `new_token()`, `random_below(1000000)` | `random(n)`: made for games, can be guessed |
| know whether a file changed | `sha256` or `blake3` | `md5`, `sha1`: broken |
| prove a message comes from someone with the same key | `hmac_sha256`, compared with `same_secret` | `sha256(key + message)` |
| prove who wrote something to everybody | `ed25519_sign`, `ed25519_check` | |
| agree on a key over an open line | `x25519`, then `hkdf` | |
| say "this is user 7" to your own server later | `sign_jwt`, `read_jwt` | an unsigned cookie |

Bytes are texts: a key of 32 bytes is a text of length 32. `to_hex`, `to_base64` and
`to_base64url` turn bytes into letters; `from_hex`, `from_base64` and `from_base64url`
turn them back, and fail with `CryptoError` when something else is in the text.

## Passwords

`hash_password(password)` gives a text such as
`$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`: Argon2id with 19 MiB of memory and two
passes, and a new random salt each time. Other programs read and write the same form.

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set stored to hash_password("correct horse")     # keep this, never the password
say check_password("correct horse", stored)      # 1
```

- `check_password(password, stored)` is false for a wrong password and also for a text
  that is no stored password.
- `old_password_hash(stored)` is true when it was stored with less work than today. After
  a good `check_password`, store the password again.

`argon2id(password, salt, kib, passes, lanes, size)`,
`scrypt(password, salt, cost, width, lanes, size)` and
`pbkdf2(Sha256, password, salt, rounds, size)` are there for formats that ask for them.

## Encryption

`seal(key, text)` uses XChaCha20-Poly1305 with a random nonce, so the same text looks
different every time. The result is 40 bytes longer than the text. `unseal(key, sealed)`
fails with `CryptoError` when the key is another one or a single bit was changed.

`seal_for(key, text, about)` ties the text to something that stays readable, such as
whose file it is. `unseal_for` needs the same words:

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set key to new_key()
set note to seal_for(key, "blood type 0", "patient 7")
attempt
  say unseal_for(key, note, "patient 8")?
rescue CryptoError why
  say why      # this was not sealed with this key, or somebody changed it
end
```

For formats that prescribe the nonce there are `chacha20_seal`/`chacha20_open` (nonce of
12 or 24 bytes) and `aes_gcm_seal`/`aes_gcm_open` (key of 16, 24 or 32 bytes, nonce of
12). **Never use a nonce twice with the same key**: that gives both texts away. When you
have the choice, use `seal`.

## Signatures and shared keys

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set secret to new_key()
set public_key to ed25519_public(secret)          # give this to everybody
set signature to ed25519_sign(secret, "I owe you 5")
say ed25519_check(public_key, "I owe you 5", signature)     # 1
say ed25519_check(public_key, "I owe you 9", signature)     # 0
```

Two people who only know each other's public key get the same secret:

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set ana to new_key()
set ben to new_key()

to key_for with my_secret: text their_public: text returns text fails CryptoError
  set shared_key to x25519(my_secret, their_public)?
  return hkdf(Sha256, shared_key, "", "chat, version 1", 32)
end

set for_ana to key_for(ana, x25519_public(ben))?
set for_ben to key_for(ben, x25519_public(ana))?
say same_secret(for_ana, for_ben)     # 1
```

`x25519` fails for the few public keys that lead to the same secret with everybody. It
does not say *who* is on the other side; that takes a signature.

## Hashes

`sha256`, `sha384`, `sha512`, `sha3_256`, `sha3_384`, `sha3_512`, `blake2b`, `blake2s`,
`blake3`, and for old formats `sha1` and `md5`. `shake128(t, size)`, `shake256(t, size)`
and `blake3_long(t, size)` give as many bytes as you ask for. With a key:
`blake2b_keyed`, `blake2s_keyed`, `blake3_keyed`; `blake3_derive(purpose, secret, size)`
makes one key out of another.

When the hash is chosen while the program runs, use `digest(Sha256, t)`. For something
long, add it piece by piece:

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set h to digesting(Sha256)
h.add("first ").add("second")
set so_far to h.copy()
say to_hex(h.finish())
```

`hmac(Sha256, key, t)` works with every hash; `hmac_sha256`, `hmac_sha384` and
`hmac_sha512` are the short forms. `siphash(key, t)` gives eight bytes for tables that
strangers can fill.

## Secrets that do not show themselves

```sdev
#!sdev v2
use "lang/stdlib/v2/crypto.sdev"

set password to Secret("hunter2")
say f"trying {password}"        # trying (secret)
say length(password.reveal())    # 7
```

A `Secret` is not printed by accident. It is **not wiped from memory** afterwards: sdev
has no way to do that.

## Tokens (JWT)

```sdev
#!sdev v2
use "lang/stdlib/v2/jwt.sdev"

record Visitor deriving json
  sub is text
  exp is number
end

set key to Hs256(new_key())
set token to sign_jwt(key, to_json(Visitor("7", unix_time() + 3600)))

attempt
  set visitor to from_json(Visitor, read_jwt(key, token)?)?
  say "hello, user " + visitor.sub
rescue JwtError why
  say why
end
```

- Keys: `Hs256`, `Hs384`, `Hs512` with a shared secret of at least 32, 48 or 64 bytes;
  `EdDsa(secret)` signs, `EdDsaPublic(public_key)` only reads.
- `read_jwt(key, token)` checks the signature, then `exp` and `nbf` where the token has
  them. The way of signing comes from your key and never from the token, so `alg: none`
  and a public key passed off as a shared secret are refused.
- `read_jwt_by(key, token, JwtRules("me.example", "shop", 30, true))` also checks who made
  the token (`iss`) and for whom (`aud`), lets clocks differ by 30 seconds, and refuses
  tokens without an end.

Everybody can read a token. Do not put secrets in it.

## Merkle trees

`merkle_root(items)` in `lang/stdlib/v2/merkle.sdev` is one hash for a whole list.
`merkle_proof(items, 5)` gives a few hashes that prove item 5 is in it, and
`merkle_check(root, item, 5, length(items), proof)` checks that without the other items.
The trees are those of RFC 9162.

## How fast

Measured on one computer, one task:

| | native (x86-64) | `sdev run` | `sdev-vm` |
|---|---|---|---|
| `hash_password` | 0.2 s | 0.1 s, through Node | 5 s |
| `ed25519_sign` | 3 ms | about 70 ms | 40 ms |
| `ed25519_check` | 5 ms | about 110 ms | |
| `sha256` | 90 MB/s | 2 MB/s | |
| ChaCha20-Poly1305 | 40 MB/s | 1.5 MB/s | |
| AES-GCM | 13 MB/s | 0.4 MB/s | |

`sdev run` lets Node do Argon2id (Node 24.7 or later), scrypt and PBKDF2. In a web page
and with an older Node, sdev does it itself: `hash_password` then takes 10 seconds or
more. Hash passwords on a server.

AES is slow because it is made without tables, whose use can give the key away.

## What to know

- **Timing.** Apart from Argon2id and scrypt, whose design needs it, nothing branches on
  a secret or uses one as a place in a list. That was a rule while writing, not
  something that was measured. `a is b` stops at the first difference, so compare
  secrets with `same_secret`.
- **Random numbers** come from the operating system. Where there are none, the program
  stops; it never makes do with worse ones.
- **A Windows `.exe`** holds what the program printed when it was built. Random numbers
  would be the same every time, so such a program is refused; use `sdev run` or build
  for Linux. The bare-metal target has no crypto.
- **Memory** used by a call is not given back while the program runs: about 20 KB for a
  signature, and 20 MB for a native `hash_password`. Restart a server that stores or
  checks very many passwords, or let a separate process do it.
- **Ed25519** follows RFC 8032 strictly. A few public keys written in an unusual way,
  which OpenSSL takes, are refused.
- The time in tokens fits until January 2038 on the virtual machines.
- Not here: RSA, the P-256 curve, X.509 certificates, secp256k1, BLS. (Secure connections
  have their own code in `tls.sdev`.)

## How it was tested

`npm run test:crypto` compares 1042 answers with `scripts/crypto/vectors.txt`. They come
from Node's crypto (OpenSSL), Python's hashlib, the RFCs, and for BLAKE3 and XChaCha20
from separate short versions that agree with the published examples. It also reads and
writes tokens and stored passwords together with Node, and tries changed texts, wrong
lengths, points of small order and lying tokens. The same test runs natively
(`npm run test:crypto-native`) and on `sdev-vm`; one answer of each kind was checked as
an ARM64 program. Once, 81,000 random cases were compared with Node natively, without a
difference.
