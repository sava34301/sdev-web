#!/usr/bin/env python3
# Writes scripts/compress/vectors.json: packed files as other programs make them, with the
# length and CRC-32 of what is in them, or the words with which sdev must refuse them.
# Needs Python's lzma, zipfile and tarfile, liblz4 and libzstd, and GNU tar:
#   wsl python3 scripts/compress/make-vectors.py
import base64, ctypes as C, io, json, lzma, os, struct, subprocess, sys, tarfile, tempfile, zipfile, zlib

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
licence = open(os.path.join(root, 'LICENSE'), 'rb').read().replace(b'\r\n', b'\n')
noise, x = bytearray(), 7
for i in range(6000): x = (x * 1103515245 + 12345) & 0x7fffffff; noise.append(x >> 16 & 255)
DATA = {'nothing': b'', 'one': b'a', 'short': b'hello hello hello', 'text': licence[:6000], 'mixed': bytes(noise[:900]) + b'ab' * 1500 + bytes(noise[:1500]) + bytes(5000), 'long': licence[:9000] * 21 + bytes(noise[:800])}
out = []
def packed(z): return base64.b64encode(zlib.compress(z, 9)).decode()  # only to keep the file small
def add(how, name, z, b=None, bad=None): out.append({'how': how, 'name': name, 'data': packed(z), **({'bad': bad} if bad else {'size': len(b), 'crc': zlib.crc32(b)})})

# ── XZ ──
F = {'crc32': dict(check=lzma.CHECK_CRC32, preset=0), 'crc64': dict(check=lzma.CHECK_CRC64, preset=6),
     'sha256': dict(check=lzma.CHECK_SHA256, filters=[{'id': lzma.FILTER_LZMA2, 'preset': 9, 'dict_size': 1 << 20, 'lc': 1, 'lp': 3, 'pb': 4}]),
     'none': dict(check=lzma.CHECK_NONE, filters=[{'id': lzma.FILTER_LZMA2, 'preset': 3, 'dict_size': 4096, 'lc': 0, 'lp': 2, 'pb': 0}])}
for n, b in DATA.items():
    for k, a in F.items(): add('xz', f'{n}, {k}', lzma.compress(b, format=lzma.FORMAT_XZ, **a), b)
    add('xz', f'{n}, two streams', lzma.compress(b[:len(b) // 3], preset=1) + bytes(8) + lzma.compress(b[len(b) // 3:], preset=2) + bytes(4), b)
z = lzma.compress(DATA['short'], preset=1)
add('xz', 'padding of 3', z + bytes(3), bad='the XZ text')
add('xz', 'not one', b'hello', bad='this is not an XZ text')
add('xz', 'with a filter for programs', lzma.compress(DATA['text'], filters=[{'id': lzma.FILTER_X86}, {'id': lzma.FILTER_LZMA2, 'preset': 1}]), bad='the XZ text uses something that sdev does not know')

# ── LZ4 ──
L = C.CDLL('liblz4.so.1')
class FI(C.Structure): _fields_ = [('size', C.c_int), ('mode', C.c_int), ('check', C.c_int), ('type', C.c_int), ('long', C.c_ulonglong), ('dict', C.c_uint), ('checks', C.c_int)]
class P(C.Structure): _fields_ = [('fi', FI), ('level', C.c_int), ('flush', C.c_uint), ('fav', C.c_uint), ('res', C.c_uint * 3)]
L.LZ4F_compressFrameBound.restype = L.LZ4F_compressFrame.restype = C.c_size_t
L.LZ4F_compressFrameBound.argtypes = [C.c_size_t, C.c_void_p]; L.LZ4F_compressFrame.argtypes = [C.c_void_p, C.c_size_t, C.c_char_p, C.c_size_t, C.c_void_p]
def frame(b, size, alone, check, checks, long, level):
    p = P(FI(size, alone, check, 0, len(b) if long else 0, 0, checks), level, 0, 0); n = L.LZ4F_compressFrameBound(len(b), C.byref(p)); o = C.create_string_buffer(n)
    k = L.LZ4F_compressFrame(o, n, b, len(b), C.byref(p)); assert k <= n; return o.raw[:k]
def block(b, best=0, d=None):
    n = len(b) + len(b) // 255 + 16; o = C.create_string_buffer(n)
    if d is not None: L.LZ4_createStream.restype = C.c_void_p; s = C.c_void_p(L.LZ4_createStream()); L.LZ4_loadDict(s, d, len(d)); k = L.LZ4_compress_fast_continue(s, b, o, len(b), n, 1)
    else: k = L.LZ4_compress_HC(b, o, len(b), n, 12) if best else L.LZ4_compress_default(b, o, len(b), n)
    assert k > 0; return o.raw[:k]
dict_ = licence[2000:5000]
for n, b in DATA.items():
    add('lz4', f'{n}, all checks', frame(b, 4, 0, 1, 1, 1, 0), b); add('lz4', f'{n}, no checks', frame(b, 7, 1, 0, 0, 0, 9), b)
    add('lz4', f'{n}, several frames', frame(b, 5, 0, 1, 0, 0, 12) + struct.pack('<II', 0x184D2A53, 5) + b'hello' + frame(b'end', 4, 1, 1, 1, 1, 1), b + b'end')
    c = block(b); add('lz4', f'{n}, the old form', struct.pack('<II', 0x184C2102, len(c)) + c, b)
    add('lz4_block', n, block(b, 1), b); add('lz4_block_with', n, block(b, 0, dict_), b)
add('lz4', 'not one', b'hello', bad='this is not an LZ4 text')

# ── Zstandard ──
Z = C.CDLL('libzstd.so.1'); S = C.c_size_t
for f in ('ZSTD_createCCtx', 'ZSTD_createCDict'): getattr(Z, f).restype = C.c_void_p
for f in ('ZDICT_trainFromBuffer', 'ZSTD_compress2', 'ZSTD_CCtx_setParameter', 'ZSTD_CCtx_loadDictionary', 'ZSTD_CCtx_setPledgedSrcSize'): getattr(Z, f).restype = S
def zstd(b, level, dic=None, **more):
    c = C.c_void_p(Z.ZSTD_createCCtx()); Z.ZSTD_CCtx_setParameter(c, 100, level)
    for k, v in more.items(): assert Z.ZSTD_CCtx_setParameter(c, dict(window=101, size=200, check=201, long=160)[k], v) < 1 << 60
    if dic: Z.ZSTD_CCtx_loadDictionary(c, dic, S(len(dic)))
    o = C.create_string_buffer(len(b) + 1000); k = Z.ZSTD_compress2(c, o, S(len(o)), b, S(len(b))); assert k < 1 << 60; return o.raw[:k]
for n, b in DATA.items():
    add('zstd', f'{n}, quick', zstd(b, 1), b); add('zstd', f'{n}, best', zstd(b, 19, check=1), b); add('zstd', f'{n}, small window', zstd(b, 5, window=10, size=0, check=1), b)
    add('zstd', f'{n}, several frames', zstd(b, 3) + struct.pack('<II', 0x184D2A50, 3) + b'abc' + zstd(b'end', 3), b + b'end')
parts = [licence[i:i + 200] for i in range(0, len(licence), 200)]; o = C.create_string_buffer(4000)
k = Z.ZDICT_trainFromBuffer(o, S(2500), b''.join(parts), (S * len(parts))(*map(len, parts)), C.c_uint(len(parts))); assert k < 1 << 60; trained = o.raw[:k]
for n, b in DATA.items(): add('zstd_trained', n, zstd(b, 5, trained, check=1), b); add('zstd_plain', n, zstd(b, 5, dict_, check=1), b)
add('zstd', 'needs a dictionary', zstd(DATA['text'], 5, trained), bad='the Zstandard text needs a dictionary that is not here')
add('zstd_plain', 'the wrong dictionary', zstd(DATA['text'], 5, trained), bad='the Zstandard text needs a dictionary that is not here')
add('zstd', 'not one', b'hello', bad='this is not a Zstandard text')

# ── ZIP ──
def zipped(make, comment=b''):
    f = io.BytesIO()
    with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as z: make(z); z.comment = comment
    return f.getvalue()
def zone(z):
    i = zipfile.ZipInfo('día/one.txt', (2026, 5, 1, 18, 30, 4)); i.compress_type = 8; z.writestr(i, DATA['text'])
    for name, b in (('empty', b''), ('raw.bin', DATA['mixed'])): i = zipfile.ZipInfo(name, (1999, 12, 31, 23, 59, 58)); z.writestr(i, b)
    z.writestr(zipfile.ZipInfo('dir/'), b'')
def files(kind, name, z, want): out.append({'how': kind, 'name': name, 'data': packed(z), 'files': want})
crc = lambda b: zlib.crc32(b)
one = [['día/one.txt', 6000, crc(DATA['text']), 'file', '2026-05-01 18:30:04'], ['empty', 0, 0, 'file', '1999-12-31 23:59:58'], ['raw.bin', len(DATA['mixed']), crc(DATA['mixed']), 'file', '1999-12-31 23:59:58'], ['dir/', 0, 0, 'folder', '']]
plain = zipped(zone); files('zip', 'plain', plain, one); files('zip', 'with a remark that looks like an end', zipped(zone, b'PK\5\6 a remark'), one)
class Pipe(io.RawIOBase):
    def __init__(s): s.b = bytearray()
    def writable(s): return True
    def write(s, x): s.b += x; return len(x)
w = Pipe()
with zipfile.ZipFile(w, 'w', zipfile.ZIP_DEFLATED) as z: zone(z)
files('zip', 'written as a stream, after something else', b'#!/bin/sh something in front\n' + bytes(w.b), one)
f = io.BytesIO()
with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as z:
    with z.open(zipfile.ZipInfo('one.txt'), 'w', force_zip64=True) as g: g.write(DATA['text'])
files('zip', 'the large form for a file', f.getvalue(), [['one.txt', 6000, crc(DATA['text']), 'file', '']])
keep, zipfile.ZIP_FILECOUNT_LIMIT = zipfile.ZIP_FILECOUNT_LIMIT, 2
files('zip', 'the large form for the list', zipped(lambda z: [z.writestr(zipfile.ZipInfo(f'n{i}'), str(i) * i) for i in range(5)]), [[f'n{i}', i, crc((str(i) * i).encode()), 'file', ''] for i in range(5)]); zipfile.ZIP_FILECOUNT_LIMIT = keep
files('zip', 'nothing in it', zipped(lambda z: 0), [])
for name in ('../evil', '/etc/x', 'a/../../x', 'C:x', '..\\x', 'a\\..\\..\\x'): add('zip', f'the name {name}', zipped(lambda z: z.writestr(zipfile.ZipInfo(name), b'x')), bad='the archive has a file with an unsafe name')
add('zip', 'no archive', DATA['text'], bad='this is not a ZIP archive'); add('zip', 'cut off', plain[:-30], bad='this is not a ZIP archive')
b = bytearray(zipped(lambda z: z.writestr(zipfile.ZipInfo('a'), b'secret'))); at = b.rindex(b'PK\1\2'); b[6] |= 1; b[at + 8] |= 1; add('zip', 'encrypted', bytes(b), bad='a in the archive is encrypted')
i = zipfile.ZipInfo('a'); i.compress_type = zipfile.ZIP_LZMA; add('zip', 'another way of packing', zipped(lambda z: z.writestr(i, DATA['short'])), bad='a is packed in a way that sdev does not know (14)')
b = bytearray(plain); b[plain.index(b'one.txt') + 1500] ^= 4; add('zip', 'damaged bytes', bytes(b), bad='día/one.txt in the archive is damaged')
b = bytearray(plain); at = b.rindex(b'PK\1\2'); b[at + 46] ^= 1; add('zip', 'two names for one file', bytes(b), bad='eir/ in the archive is damaged')
b = bytearray(plain); at = b.rindex(b'PK\5\6'); b[at + 8] = b[at + 10] = 9; add('zip', 'more files than there are', bytes(b), bad='the archive is damaged')
b = bytearray(plain); at = b.rindex(b'PK\5\6'); b[at + 4] = b[at + 6] = 1; add('zip', 'one of several', bytes(b), bad='this archive is one part of several')

# ── tar ──
def tarred(fmt, make):
    f = io.BytesIO()
    with tarfile.open(fileobj=f, mode='w', format=fmt) as t: make(t)
    return f.getvalue()
def put(t, name, b=b'', **more):
    i = tarfile.TarInfo(name); i.size = len(b); i.mtime = 1777000000
    for k, v in more.items(): setattr(i, k, v)
    t.addfile(i, io.BytesIO(b))
deep = 'a/' * 45 + 'a deep name that is long'; long = 'día/' + 'x' * 200; far = '../' + 'y' * 150
def tone(t):
    put(t, 'one.txt', DATA['text'], mode=0o755); put(t, './empty'); put(t, deep, b'deep')
    if t.format != tarfile.USTAR_FORMAT: put(t, long, b'long'); put(t, 'l/ink', type=tarfile.SYMTYPE, linkname=far)
    put(t, 'dir', type=tarfile.DIRTYPE, mode=0o755); put(t, 'dir/again', type=tarfile.LNKTYPE, linkname='one.txt'); put(t, 'dir/s', type=tarfile.SYMTYPE, linkname='../one.txt'); put(t, 'last', DATA['mixed'])
def tlist(fmt):
    t = lambda name, b, kind='file', target='', mode=420: [name, len(b), crc(b), kind, target, mode, 1777000000]
    return [t('one.txt', DATA['text'], mode=493), t('empty', b''), t(deep, b'deep')] + ([] if fmt == tarfile.USTAR_FORMAT else [t(long, b'long'), t('l/ink', b'', 'link', far)]) + \
        [t('dir', b'', 'folder', mode=493), t('dir/again', b'', 'same', 'one.txt'), t('dir/s', b'', 'link', '../one.txt'), t('last', DATA['mixed'])]
for fmt, name in ((tarfile.PAX_FORMAT, 'PAX'), (tarfile.GNU_FORMAT, 'GNU'), (tarfile.USTAR_FORMAT, 'USTAR')): files('tar', name, tarred(fmt, tone), tlist(fmt))
whole = tarred(tarfile.PAX_FORMAT, tone); files('tar', 'one block of zeros at the end', whole.rstrip(b'\0') + bytes(-len(whole.rstrip(b'\0')) % 512) + bytes(512), tlist(0)[:-1] + [tlist(0)[-1]]) if DATA['mixed'][-1] else None
with tempfile.TemporaryDirectory() as d:
    os.makedirs(d + '/t/sub/' + 'n' * 120); open(d + '/t/sub/' + 'n' * 120 + '/file', 'wb').write(b'by GNU'); os.symlink('sub', d + '/t/link')
    for how in ('gnu', 'posix', 'v7' if 0 else 'oldgnu'):
        z = subprocess.run(['tar', '-c', '--sort=name', f'--format={how}', '--mtime=@1777000000', '--mode=u=rwX,go=rX', '-C', d + '/t', '.'], capture_output=True, check=True).stdout
        files('tar', f'the program tar, {how}', z, [['.', 0, 0, 'folder', '', 493, 1777000000], ['link', 0, 0, 'link', 'sub', 511 if 0 else None, 1777000000], ['sub', 0, 0, 'folder', '', 493, 1777000000], ['sub/' + 'n' * 120, 0, 0, 'folder', '', 493, 1777000000], ['sub/' + 'n' * 120 + '/file', 6, crc(b'by GNU'), 'file', '', 420, 1777000000]])
    with open(d + '/holes', 'wb') as f: f.seek(1 << 20); f.write(b'x')
    for how in ('gnu', 'posix'): add('tar', f'holes, {how}', subprocess.run(['tar', '-cS', f'--format={how}', '-C', d, 'holes'], capture_output=True, check=True).stdout, bad='the archive has a file with holes')
S_, F_ = tarfile.SYMTYPE, tarfile.REGTYPE
for name, list_, bad in (('../x', [('../x', F_, '')], 'the archive has a file with an unsafe name'), ('/x', [('/x', F_, '')], 'the archive has a file with an unsafe name'), ('a link to /etc', [('a', S_, '/etc')], 'the archive has a link that leads out'),
    ('a link up and out', [('a/b', S_, '../../x')], 'the archive has a link that leads out'), ('a link with .. behind a name', [('a', S_, 'b/..')], 'the archive has a link that leads out'), ('through a link', [('a', S_, 'b'), ('a/c', F_, '')], 'the archive wants to write through a link: a/c'),
    ('a hard link out', [('a', tarfile.LNKTYPE, '../b')], 'the archive has a link that leads out'), ('a device', [('d', tarfile.CHRTYPE, '')], 'the archive has a device'), ('a pipe', [('p', tarfile.FIFOTYPE, '')], 'the archive has a pipe')):
    add('tar', name, tarred(tarfile.PAX_FORMAT, lambda t: [put(t, a, type=k, linkname=l) for a, k, l in list_]), bad=bad)
b = bytearray(whole); b[3] ^= 1; add('tar', 'a damaged head', bytes(b), bad='this is not a tar archive, or it is damaged'); add('tar', 'cut off', whole[:3000], bad='the archive ends too early'); add('tar', 'more after the end', whole + b'x', bad='something follows after the end'); add('tar', 'no archive', DATA['text'], bad='this is not a tar archive')
json.dump({'dictionary': base64.b64encode(dict_).decode(), 'trained': base64.b64encode(trained).decode(), 'vectors': out}, open(os.path.join(root, 'scripts/compress/vectors.json'), 'w', newline='\n'), indent=0, ensure_ascii=False)
print(len(out), 'files')
