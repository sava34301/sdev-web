# gRPC in sdev v2

With gRPC a program calls functions of a program on another computer, in whatever
language that one is written. Both sides agree on a `.proto` file, which lists the
functions and the messages. `sdev proto` makes sdev code from it.

## From the `.proto` file to a program

`greeter.proto`:

```proto
syntax = "proto3";
package hello.v1;

message HelloRequest { string name = 1; }
message HelloReply { string text = 1; }
message Number { int32 value = 1; }

service Greeter {
  rpc SayHello (HelloRequest) returns (HelloReply);
  rpc CountTo (Number) returns (stream Number);
  rpc AddUp (stream Number) returns (Number);
  rpc Chat (stream HelloRequest) returns (stream HelloReply);
}
```

```sh
sdev proto greeter.proto -o greeter.sdev
```

Files that yours imports are looked for next to it, or in `-I <folder>`. Run the command
again when the `.proto` file changes, and do not edit what it made.

## A server

```sdev norun
#!sdev v2
use "greeter.sdev"

to hello with q: HelloRequest, call: GrpcCall returns HelloReply fails GrpcError
  if q.name is ""
    fail GrpcError(GrpcInvalidArgument, "who are you?")
  end
  return HelloReply("Hello, " + q.name + "!")
end

to count with q: Number, talk: GrpcTalk of Number and Number fails GrpcError
  for i in 1..q.value
    talk.send(Number(i))?
  end
end

to add_up with talk: GrpcTalk of Number and Number returns Number fails GrpcError
  set total to 0
  while talk.receive()? is Some n
    set total to total + n.value
  end
  return Number(total)
end

to chat with talk: GrpcTalk of HelloRequest and HelloReply fails GrpcError
  while talk.receive()? is Some m
    talk.send(HelloReply("You said " + m.name))?
  end
end

set greeter to GreeterServer(say_hello: hello, count_to: count, add_up: add_up, chat: chat)
serve(50051, greeter_routes(greeter))?
```

- One function for each `rpc`. Where the `.proto` file says `stream`, the function gets a
  `GrpcTalk`: `receive()` gives the next message, `None` after the last; `send(message)`
  sends one. `GrpcTalk of Question and Answer`: first what comes in, then what goes out.
- `greeter_routes(…)` is a list of routes. Web pages and several services share one server:
  `serve(8080, greeter_routes(greeter) + [on_get("/", r => ok("hi"))])?`.
  `serve_at("0.0.0.0", port, routes)` lets other computers in.
- `fail GrpcError(status, why)` tells the caller what is wrong. The statuses are
  `GrpcCancelled`, `GrpcUnknown`, `GrpcInvalidArgument`, `GrpcDeadlineExceeded`,
  `GrpcNotFound`, `GrpcAlreadyExists`, `GrpcPermissionDenied`, `GrpcResourceExhausted`,
  `GrpcFailedPrecondition`, `GrpcAborted`, `GrpcOutOfRange`, `GrpcUnimplemented`,
  `GrpcInternal`, `GrpcUnavailable`, `GrpcDataLoss` and `GrpcUnauthenticated`.
- A function that breaks in another way gives the caller `GrpcUnknown` without details; what
  happened is printed to the error output, and the server goes on.
- `call.header("x-user")` is what came along with the call, `call.add_trailer("x-took", "5")`
  goes along with the answer. Names that end with `-bin` may hold any bytes. In a function
  with a `GrpcTalk` it is `talk.call`.
- Work that takes long asks `call.wanted()` now and then: `false` means that the caller gave
  up or its time is over. `call.time_left()` is in milliseconds.

## A client

```sdev norun
#!sdev v2
use "greeter.sdev"

to main_part fails GrpcError
  set greeter to GreeterClient(grpc("http://localhost:50051"))
  set reply to greeter.say_hello(HelloRequest("Ana"))?
  say reply.text

  set numbers to greeter.count_to(Number(3))?
  while numbers.receive()? is Some n
    say n.value
  end

  set sum_ to greeter.add_up()?
  for i in 1..10
    sum_.send(Number(i))?
  end
  set total to sum_.answer()?
  say total.value

  set talk to greeter.chat()?
  talk.send(HelloRequest("one"))?
  say talk.receive()?
  talk.finish()
end

attempt
  main_part()?
rescue GrpcError status why
  say f"{status}: {why}"
end
```

- `https://` addresses work under `sdev run` and in native Linux programs.
- `GrpcLink(address, headers, wait, most)` is the long form of `grpc(address)`:
  `GrpcLink("https://api.example.com", [Header("authorization", "Bearer …")], 5000)`
  sends a header with every call and gives each 5 seconds. The other side is told the time
  too. Without `wait` a call takes as long as it needs. Answers longer than `most` bytes
  (4 MB unless you say otherwise) are refused.
- `answer()` says "that was all from me" and waits for the one answer; `finish()` only says it.
- `send` gives `false` when the other side wants no more; the next `receive` or `answer`
  tells why.
- Call `close()` when you leave before the last message, so that the other side stops too.
- All calls to one address share a connection, also from many tasks. One task may send while
  another receives. A call that the other side never looked at is asked again by itself.

## Messages

Every message is a record that starts out empty, so name only the fields you want:
`Person(name: "Ana", tags: ["a", "b"])`. It can be shown and compared.

| `.proto` | sdev |
|---|---|
| `string`, `bytes` | `text` (a `string` must be valid UTF-8) |
| `bool` | `truth` |
| `double`, `float` | `decimal` |
| `int32`, `sint32`, `uint32`, `fixed32`, `sfixed32` | `number`; an unsigned one from 2147483648 on is below zero, as in Java. `pb_unsigned(n)` gives its digits |
| `int64`, `sint64`, `uint64`, `fixed64`, `sfixed64` | `text` with the digits, such as `"5000000000"`, as in the JSON form of protobuf; `int(…)` makes a number of it |
| `optional`, another message | `maybe` |
| `repeated` | `list of` |
| `map<string, int32> ages` | a list of `…AgesEntry(key, value)`; reading keeps the last value of a key |
| `enum Color { RED = 0; }` | `choice Color` with `ColorRed`, and `ColorUnlisted n` for numbers that are not in the file |
| `oneof contact { string mail = 1; }` | `maybe` a `choice` such as `PersonContact` with `PersonContactMail value` |
| `message Outer { message Inner {} }` | `OuterInner` |

A name that sdev needs itself gets a `_` (`end_`, `tag_`), and a message called like something
in the libraries another word (`RequestMessage`).

Messages work without gRPC too, for files or other connections:

```sdev norun
set bytes to pack_person(Person(name: "Ana"))?
set person to unpack_person(bytes)?
```

Both fail with `BadProto`. For a `.proto` file without a service, `sdev proto` makes code
that needs no network at all.

Packed messages are always understood (gzip and deflate). To send packed ones, say so in the
link: `GrpcLink(address, pack: true)`. Then everything goes as gzip that becomes smaller
that way, and a server written in sdev packs its answers too. What is damaged, or would become
longer than `most`, ends the call with an error.

## Tests need no network

A function of the server is an ordinary function:

```sdev norun
test "it greets"
  set reply to hello(HelloRequest("Ana"), GrpcCall())?
  assert reply.text is "Hello, Ana!"
end
```

## What it does not do

- It runs under `sdev run`, as a native Linux program and on `sdev-vm` (there without
  `https`), but not in a web page or a Windows `.exe`.
- A server has no `https` of its own: put a proxy that speaks HTTP/2 to both sides before it.
- A server sends no headers before the first answer, only trailers after the last one.
  There is no reflection, health check or balancing between addresses.
- Fields that the `.proto` file does not know are left out when a message is written again.
- `proto2` works except for groups and extensions; default values written in the file are not
  used. Names in the JSON form and custom options are ignored.
- Compiling a program that uses gRPC takes a few seconds under `sdev run`.

It was tested with Node's HTTP/2 on the other side, with peers that break the rules on purpose,
and with 633 messages compared with Google's own library (`npm run test:grpc`). It has not
met another gRPC library yet.
