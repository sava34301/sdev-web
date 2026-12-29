# Compression and archives in sdev v2

Make texts and files smaller, and whole again: gzip, zlib, Deflate, Zstandard, LZ4, Snappy
and XZ both ways, Brotli for reading, ZIP and tar archives. Everything is written in sdev, so
it works the same under `sdev run`, in native programs, in a web page and on `sdev-vm`, and
the packed bytes are the same everywhere.

```sdev
#!sdev v2
use "lang/stdlib/v2/compress.sdev"

set letter to join(["Dear Ana, it rains." for i in 1..100], " ")
set small to gzip(letter)
say length(letter)                    # 1999
say length(small) < 100               # 1, which means yes
say gunzip(small)? is letter          # 1, which means yes
```

Bytes are texts: `read_file` gives a file's exact bytes, `write_file` writes them.

## Which one

| You want | Use |
|---|---|
| the best choice when you decide on both ends | `zstd`, `unzstd` |
| what every program and browser reads | `gzip`, `gunzip` |
| the least bytes, time does not matter | `xz`, `unxz` |
| the least work, size matters less | `lz4`, `unlz4`, or `snappy`, `unsnappy` |
| what is inside PNG, PDF and many protocols | `zlib`, `unzlib`, or without anything around it `deflate`, `inflate` |
| to read what web servers send as `br` | `unbrotli`, with `use "lang/stdlib/v2/brotli.sdev"` |

One megabyte of this documentation, on the virtual machine (a laptop, one run each):

| | bytes | pack | unpack |
|---|---|---|---|
| `gzip` | 336,965 | 1.6 s | 0.3 s |
| `zstd` | 301,474 | 1.8 s | 0.3 s |
| `xz` | 301,548 | 3.1 s | 1.0 s |
| `lz4` | 434,324 | 0.4 s | 0.2 s |
| `snappy` | 409,454 | 0.6 s | 0.1 s |

`gzip_level(t, 1)` is quick and `gzip_level(t, 9)` makes the smallest text; without a level
it is 6. The same goes for `zlib_level`, `deflate_level`, `zstd_level`, `lz4_level` and
`xz_level`. Level 0 does not pack at all with gzip, zlib and Deflate.

## When something is wrong

Whatever unpacks can fail with `CompressError`: the text is damaged, cut off, something else,
or followed by something else. Nothing is given back then.

A few bytes can unpack to gigabytes. So everything stops at 64 MiB, and `gunzip_most(t, most)`
and its relatives (`unzstd_most`, `unxz_most`, `unlz4_most`, …) take a limit of your own. Set
a small one for whatever strangers send:

```sdev
#!sdev v2
use "lang/stdlib/v2/compress.sdev"
to upload with body: text returns text
  attempt
    return "got " + gunzip_most(body, 1000000)?
  rescue CompressError why
    return "no: " + why
  end
end
say upload(gzip("hello"))                                  # got hello
say upload("hello")                                        # no: this is not a gzip text
say upload(gzip(join(["0" for i in range(1000001)], "")))  # no: the text would become larger than allowed
```

Checksums find accidents, not forgery. Raw Deflate, Brotli and raw Snappy have none, so damage
in them can go unnoticed. Against forgery use [crypto](crypto.md).

## In pieces

For what does not fit into memory at once, or arrives bit by bit:

```sdev
#!sdev v2
use "lang/stdlib/v2/compress.sdev"
to go fails CompressError
  set pack to gzipping()
  set unpack to gunzipping()
  for each line in ["one\n", "two\n", "three\n"]
    set ready to pack.add(line) + pack.flush()   # flush: the other side can read all of it so far
    set text_ to unpack.add(ready)?
    say trim(text_)
  end
  set rest to unpack.add(pack.finish())?
  set more_ to unpack.finish()?                  # fails when the end is missing
  say length(rest + more_)
end
go()?
```

`add` may give an empty text: packers collect before they write. Leave `flush` out where
nobody waits; each one costs some bytes. There are `gzipping`, `zlibbing`, `deflating`,
`zstding`, `lz4ing` and `snappying`, and for the way back `gunzipping`, `unzlibbing`,
`inflating`, `unzstding`, `unlz4ing`, `unsnappying`, `unxzing` and `unbrotling`. These
have no limit except 2 GB, since they keep nothing: count what comes out yourself.

## Zstandard: many small texts

Small texts pack badly alone. With a dictionary, a text that looks like the others, they
become much smaller. Both sides need the same one:

```sdev
#!sdev v2
use "lang/stdlib/v2/compress.sdev"
to go fails CompressError
  set like to dictionary("{\"name\": \"Ana\", \"city\": \"Sofia\", \"country\": \"Bulgaria\"}")?
  set t to "{\"name\": \"Boris\", \"city\": \"Varna\", \"country\": \"Bulgaria\"}"
  say length(zstd_with(t, like)) < length(zstd(t))   # 1, which means yes
  say unzstd_with(zstd_with(t, like), like)? is t    # 1, which means yes
end
go()?
```

`dictionary` also takes one that `zstd --train` made. In pieces: `zstding_with(d)` and
`unzstding_with(d)`. `zstd_head(t)` tells how large a text becomes, how much memory that takes,
the number of its dictionary and whether it has a checksum, without unpacking it.
LZ4 blocks can use a text before them too: `lz4_block_with(t, before)` and
`unlz4_block_with(t, most, before)`.

## ZIP archives

```sdev
#!sdev v2
use "lang/stdlib/v2/zip.sdev"
to go fails ZipError
  set box to new_zip()
  box.put("notes.txt", "remember the milk")
  box.put_level("photo.jpg", "…", 0)      # 0: as it is, it is packed already
  box.folder("empty")
  set all_ to box.finish()                # write_file("all.zip", all_)

  set box to open_zip(all_)?
  for each f in box.files
    say f"{f.name} {f.size} {f.folder}"
  end
  say box.read("notes.txt")?              # remember the milk
end
go()?
```

`has_file(name)` asks, `read_most(name, most)` limits, `open_zip_most(t, most)` limits how
many files there may be. The same files always make the same archive; it carries the date
1980-01-01.

## tar archives

```sdev
#!sdev v2
use "lang/stdlib/v2/tar.sdev"
to go fails TarError, CompressError
  set box to new_tar()
  box.put("run.sh", "echo hi")
  box.put_file(TarFile("bin/tool", mode: 493, modified: 1777000000), "…")   # 493: rwxr-xr-x
  box.link("latest", "run.sh")
  set all_ to gzip(box.finish())          # write_file("all.tar.gz", all_)

  set box to open_tar(gunzip(all_)?)?
  for each f in box.files
    say f"{f.kind} {f.name} {f.size} {f.target}"
  end
  say box.read("run.sh")?                 # echo hi
end
go()?
```

`new_tar()` writes what every tar reads (USTAR, and PAX for long names), `new_gnu_tar()` the
form of GNU tar. To write in pieces: `begin(TarFile(name, size: n))`, then `add(bytes)`, and
`take()` gives what is ready. To read in pieces, `untarring()` gives a list of `Begins file`,
`Bytes text` and `Ends`:

```sdev
#!sdev v2
use "lang/stdlib/v2/tar.sdev"
to go fails TarError
  set box to new_tar()
  box.put("a.txt", "one")
  set pipe to untarring()
  for each part in pipe.add(box.finish())?
    match part
      Begins f -> say f.name
      Bytes b -> say b
      Ends -> say "that was all of it"
    end
  end
  set rest to pipe.finish()?
end
go()?
```

## Archives from strangers

Both kinds refuse an archive as a whole when a name would leave the folder it is unpacked
into (`../x`, `/x`, `C:x`), so you can write each file where its name says. tar also
refuses links that lead out, files that would go through a link, devices, pipes, and files
with holes. ZIP refuses encrypted files and archives in several parts. A file that is damaged
or longer than it says fails when you read it.

You still choose where to write, and whether a file that exists may be replaced.

## Packed web pages and calls

`http_compress.sdev` packs what a web server answers and unpacks what other servers send:

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http_compress.sdev"
serve(8080, packing([on_get("/", r => html("<h1>Hello</h1>"))]))?
```

See [HTTP and WebSockets](http-and-websockets.md#packed-pages) and, for gRPC,
[Messages](grpc.md#messages).

## Checksums

`crc32`, `crc32c`, `adler32` and `xxh32` give a number of 32 bits, whose upper half is shown
below zero as elsewhere in sdev; `crc64` gives 16 letters. `crc32_on(before, t)` goes on
from an earlier one.

## Limits

- XZ and LZ4 with settings that sdev does not write are read all the same, except XZ's extra
  filters for programs (x86, ARM, …) and LZ4 frames with a dictionary number. Those fail with a
  clear error.
- Brotli is only read. Pack with `zstd` instead.
- ZIP files are written up to 65,534 files and 2 GB; larger ones (ZIP64) are read. No passwords.
- `xz` packs about as well as the program `xz` in its quick modes, and up to a tenth, on
  tiny texts a third, worse than its best.
- A program does not give memory back before it ends: each text of a few KB costs between 10
  and 140 KB of memory. A server that packs a million answers needs to be restarted
  now and then.
- The library makes a program start about half a second later under `sdev run`, Brotli two
  seconds, because it is compiled along. Native programs start at once.

## How it was tested

`npm run test:compress` unpacks files made by Node's zlib, Python's lzma, zipfile and tarfile,
liblz4, libzstd and GNU tar (`scripts/compress/vectors.json`), whole and in pieces, and lets
Node, Python and separate small readers (`scripts/compress/readers.mjs`) read what sdev packs.
It damages every format in hundreds of ways: each must fail or give the same text, except where
a format has no checksum. It asks and answers packed web pages together with Node. The same
test runs natively (`npm run test:compress-native`), there with ten times as many damaged
texts, and on `sdev-vm`. Once, 40,000 damaged texts of each kind were tried natively. All
packers and one text of each kind were also checked as ARM64 programs, and one of each kind
in a web page.
