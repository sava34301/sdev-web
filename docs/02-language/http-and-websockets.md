# HTTP and WebSockets in sdev v2

`lang/stdlib/v2/http.sdev` asks web servers for things and is a web server.
`lang/stdlib/v2/websocket.sdev` adds WebSockets. Every visitor of a server has a
task of their own, so a slow one keeps nobody waiting.

## A server

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http.sdev"

to hello with r: Request returns Response
  return ok("Hello, " + r.part("name") + "!")
end

serve(8080, [
  on_get("/", r => html("<h1>It works</h1>")),
  on_get("/hello/:name", hello),
  on_post("/twice", r => ok(r.body + r.body))
])?
```

Start it with `sdev run server.sdev` and open `http://localhost:8080/hello/Ana`.

- `serve(port, routes)` answers this computer only.
  `serve_at("0.0.0.0", port, routes)` lets other computers in.
- In a pattern, `:name` stands for one part of the path and `*rest` for all that is
  left. The first route that fits answers. `route("PUT", pattern, handler)` is for
  any other method, `"*"` for all of them.
- A request has `method`, `address`, `headers` and `body`, and
  `r.path()`, `r.part("name")`, `r.query("q")` (after the `?`), `r.field("email")`
  (a form that was sent) and `r.header("Accept")`. All but `path` and `part` give a
  `maybe`: `r.query("q") ?? "nothing"`.
- Answers: `ok(text)`, `html(text)`, `json_text(text)`, `redirect(address)`,
  `not_found()`, and `answer(status, kind, body)` for the rest.
  With a record that derives `json`: `json_text(to_json(user))`.
- A handler that breaks gives its visitor a 500 and the server goes on; what
  happened is printed to the error output.

What visitors send is limited: 100 headers, 64 KB of them, a body of 10 MB, 30
seconds for a request, 200 visitors at a time.

The `?` after `serve(…)` ends the program with the reason when the port is taken.

## Asking

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http.sdev"

to show with url: text needs Http
  attempt
    set r to Http.get(url)?
    say f"{r.status}: {length(r.body)} bytes"
  rescue HttpError why
    say why
  end
end
show("https://example.com/")
```

`Http.get(address)`, `Http.post(address, kind, body)` and `Http.send(request)` fail
with `HttpError` when there is no answer. An answer such as 404 is an answer: look at
`status`. Redirects are followed, at most ten. Certificates are always checked.
Put text into an address with `web_encode`.

Several pages at once, four at a time:

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http.sdev"
to size_of with url: text returns number needs Http
  set r to Http.get(url) ?? not_found()
  return length(r.body)
end
say map_together(["http://example.com/", "http://example.org/"], u => size_of(u))
```

## Packed pages

Texts become much smaller on the way when both sides pack them:

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http_compress.sdev"
to home with r: Request returns Response
  return html("<h1>Hello</h1>")
end
serve(8080, packing([on_get("/", home)]))?
```

`packing(routes)` answers with zstd or gzip when the visitor says that it can unpack it, the
answer is a text such as HTML, JSON or CSS, and it has at least 500 bytes. Pictures, events and
answers that go on stay as they are, as do those with `Cache-Control: no-transform`.
It adds `Vary: Accept-Encoding` and turns an `ETag` into a weak one.

> When an answer holds a secret and also something the visitor sent, its length tells an
> onlooker over time what the secret is (the BREACH attack). Leave such routes out of `packing`.

To ask for packed answers, use the layer `Http.packed`; everything else stays the same:

```sdev norun
provide Http.packed
  say Http.get("https://example.com/")?.body
end
```

It unpacks zstd, gzip and deflate, up to 64 MiB, and fails with `HttpError` when that does not
work. A server reads a packed request with `unpacked_request(r, most)?`; without that,
`r.body` is what came in. More: [Compression](compression.md).

## Tests need no network

`respond(routes, request)` gives the answer of your routes, and the layer
`Http.pretend` answers what your program asks for:

```sdev
#!sdev v2
use "lang/stdlib/v2/http.sdev"

set routes to [on_get("/hello/:name", r => ok("Hello, " + r.part("name") + "!"))]
say respond(routes, request("GET", "/hello/Ana")).body
say respond(routes, request("GET", "/other")).status

to title_of with url: text returns text needs Http fails HttpError
  return Http.get(url)?.body
end
provide Http.pretend(r => ok("the page " + r.address))
  say title_of("http://example.com/") ?? "no answer"
end
```

## Answers that go on

`events` sends events to a page's `EventSource`. The function gets the open stream;
`event` gives `false` once the visitor has left.

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http.sdev"
to clock with out: Stream
  set n to 0
  while out.event("tick " + str(n))
    wait 1000
    set n to n + 1
  end
end
serve(8080, [on_get("/clock", r => events(clock))])?
```

`out.named_event(name, data)` gives the event a name, and `streaming(kind, function)`
with `out.send(piece)` sends anything else piece by piece.

## WebSockets

```sdev norun
#!sdev v2
use "lang/stdlib/v2/websocket.sdev"
to echo with s: Socket
  while s.receive() is Some message
    s.send("you said " + message)
  end
end
serve(8080, [on_socket("/echo", echo)])?
```

The other side, in another program:

```sdev norun
#!sdev v2
use "lang/stdlib/v2/websocket.sdev"
to talk fails HttpError
  set s to open_socket("ws://localhost:8080/echo")?
  s.send("hi")
  say s.receive() ?? "it is over"
  s.close()
end
talk()?
```

`receive` waits for the next message and gives `None` once the conversation is over.
`send` gives `false` then. `send_bytes` is for data that is not text. A socket may be
handed to other tasks: one can receive while others send, and messages never mix.
Pings are answered for you, and a side that is silent for two minutes and does not
answer a ping counts as gone.

## Starting and stopping

`open_door` takes the port and `answer_door` answers, for a program that has to know
the port or does something else at the same time. Port 0 takes any free one.
Cancelling the task closes every connection.

```sdev norun
#!sdev v2
use "lang/stdlib/v2/http.sdev"
to try_it needs Http fails HttpError
  set door to open_door("127.0.0.1", 0)?
  together
    set server to start answer_door(door, [on_get("/", r => ok("hi"))])?
    say Http.get(f"http://127.0.0.1:{door_port(door)}/")?.body
    server.cancel()
  end
end
try_it()?
```

While a task waits for the network, and in every program that has used it,
`wait 1000` is a real second.

## Where it works

| | asking | `https` | server | WebSockets |
|---|---|---|---|---|
| `sdev run` | yes | yes | yes | yes |
| native Linux (x86-64, arm64) | yes | yes | yes | yes |
| `sdev-vm` (the C program) | yes | no | yes | yes, `ws://` |
| a web page | yes, where the site allows it | yes | no | no |
| Windows `.exe` | no | no | no | no |

What is missing says so in a clear message. A server speaks `http` only: for `https`, put a
proxy such as nginx or Caddy before it.

### Secure addresses in native programs

`https://` and `wss://` need nothing extra: the program holds all of it, written in sdev, and
uses no other library. A connection is refused, with the reason, unless the certificate leads to
one this computer trusts, belongs to that name and is in date.

- The certificates to trust come from the usual place of the Linux system
  (`/etc/ssl/certs/ca-certificates.crt` and its like). `SSL_CERT_FILE=/path/list.pem ./program`
  names another list, for a company's own or for tests. A bare container may have none: install
  the package `ca-certificates`.
- It speaks TLS 1.3 and 1.2 with AES-GCM and ChaCha20-Poly1305. Older versions are refused.
- It does not ask whether a certificate was called back (revoked), shows no certificate of its
  own, and cannot use Ed25519 or P-521 certificates.
- It was tested against OpenSSL and against servers that cheat, but nobody outside has reviewed
  it. Where much depends on it, let a proxy with a well-known library make the connection.
- Questions to a site that speaks HTTP/2 share one connection; with HTTP/1.1 each makes a new one.

### Limits

- HTTP/2 needs no change in a program. An `https://` address uses it when the site offers it;
  `h2c://host:port/` asks for it without https. A server answers both versions at the same door
  (`r.part("http")` tells which), but only without https, since servers have no https yet.
  There is no push, no `Upgrade: h2c`, and no WebSocket over HTTP/2.
  [gRPC](grpc.md) runs on top of it.
- IPv6 works under `sdev run` only.
- sdev does not give memory back while a program runs. A plain request takes about 7 to 17 KB,
  so a server uses roughly 1 GB for every 60,000 to 150,000 requests: let whatever
  starts it restart it now and then. The virtual machine stops at 4 GB (`sdev-vm` at 1 GB) and says so.
- A program from a share link needs the line `# needs net`.
