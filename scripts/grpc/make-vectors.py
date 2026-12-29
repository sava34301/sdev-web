"""Writes scripts/grpc/vectors.txt with Google's own protobuf (pip package `protobuf`).

Each line is: message, bytes, and what these bytes are once read and written again in
the order of the fields ("-" when they are not a message). scripts/test-grpc.mjs
compares sdev's code from `sdev proto` with it, so that test needs no Python.

    python scripts/grpc/make-vectors.py
"""
import pathlib
import random
import re

from google.protobuf import descriptor_pb2, descriptor_pool, message_factory
from google.protobuf import unknown_fields
from google.protobuf import struct_pb2, timestamp_pb2  # noqa: F401  (they fill the pool)

here = pathlib.Path(__file__).parent
rand = random.Random(20261226)
F = descriptor_pb2.FieldDescriptorProto
SCALAR = {n: getattr(F, "TYPE_" + n.upper()) for n in (
    "double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool string bytes").split()}


# A second reader of .proto files, just good enough for the ones here.
def load(name, pool):
    text = re.sub(r"//[^\n]*|/\*.*?\*/", "", (here / name).read_text(encoding="utf8"), flags=re.S)
    toks = re.findall(r'"[^"]*"|[\w.]+|[^\s\w]', text)
    f = descriptor_pb2.FileDescriptorProto(name=name)
    pos = 0

    def until(end):
        nonlocal pos
        out = []
        while toks[pos] != end:
            out.append(toks[pos])
            pos += 1
        pos += 1
        return out

    def enum(e):
        nonlocal pos
        e.name = toks[pos + 1]
        pos += 3
        while toks[pos] != "}":
            t = until(";")
            if t[0] == "option":
                e.options.allow_alias = True
            else:
                e.value.add(name=t[0], number=int("".join(t[2:])))
        pos += 1

    def field(m, t, oneof=None):
        label = F.LABEL_OPTIONAL
        x = m.field.add()
        if t[0] in ("repeated", "optional", "required"):
            label = getattr(F, "LABEL_" + t[0].upper())
            if t[0] == "optional" and f.syntax == "proto3":
                x.proto3_optional = True
            t = t[1:]
        if t[0] == "map":
            key, value, name_, number = t[2], t[4], t[6], int(t[8])
            e = m.nested_type.add(name="".join(p.capitalize() for p in name_.split("_")) + "Entry")
            e.options.map_entry = True
            field(e, [key, "key", "=", "1"])
            field(e, [value, "value", "=", "2"])
            x.type_name = e.name
            label = F.LABEL_REPEATED
        else:
            name_, number = t[1], int(t[3])
            if t[0] in SCALAR:
                x.type = SCALAR[t[0]]
            else:
                x.type_name = t[0]
            if "packed" in t:
                x.options.packed = t[t.index("packed") + 2] == "true"
        x.name, x.number, x.label = name_, number, label
        if oneof is not None:
            x.oneof_index = oneof

    def message(m):
        nonlocal pos
        m.name = toks[pos + 1]
        pos += 3
        while toks[pos] != "}":
            if toks[pos] == "message":
                message(m.nested_type.add())
            elif toks[pos] == "enum":
                enum(m.enum_type.add())
            elif toks[pos] == "oneof":
                m.oneof_decl.add(name=toks[pos + 1])
                pos += 3
                while toks[pos] != "}":
                    field(m, until(";"), 0)
                pos += 1
            elif toks[pos] in ("reserved", "extensions"):
                until(";")
            else:
                field(m, until(";"))
        pos += 1
        for x in m.field:  # every `optional` has a oneof of its own, after the real ones
            if x.proto3_optional:
                x.oneof_index = len(m.oneof_decl)
                m.oneof_decl.add(name="_" + x.name)

    while pos < len(toks):
        if toks[pos] == "syntax":
            f.syntax = until(";")[2].strip('"')
        elif toks[pos] == "package":
            f.package = until(";")[1]
        elif toks[pos] == "import":
            f.dependency.append(until(";")[-1].strip('"'))
        elif toks[pos] == "message":
            message(f.message_type.add())
        elif toks[pos] == "enum":
            enum(f.enum_type.add())
        elif toks[pos] == "extend":
            until("}")
        else:
            until(";")
    pool.Add(f) if hasattr(pool, "Add") else pool.AddSerializedFile(f.SerializeToString())


pool = descriptor_pool.Default()
for one in ("other/shared.proto", "kinds.proto", "old.proto"):
    load(one, pool)
Everything, Old = (message_factory.GetMessageClass(pool.FindMessageTypeByName(n)) for n in ("kinds.Everything", "old.Old"))


def number(bits, signed):
    n = rand.getrandbits(rand.randint(1, bits - (1 if signed else 0)))
    if rand.random() < 0.1:
        n = (1 << (bits - (1 if signed else 0))) - 1
    return -n - rand.randint(0, 1) if signed and rand.random() < 0.4 else n


def value(fd):
    t = fd.type
    if t in (F.TYPE_DOUBLE, F.TYPE_FLOAT):
        return rand.choice([0.5, -0.0, 1e300 if t == F.TYPE_DOUBLE else 1e38, float("inf"), rand.gauss(0, 1000), 5e-324 if t == F.TYPE_DOUBLE else 1e-45, 0.1])
    if t == F.TYPE_BOOL:
        return rand.random() < 0.6
    if t == F.TYPE_STRING:
        return "".join(rand.choice("ab é€𝄞\0\"\\\n") for _ in range(rand.choice([0, 1, 5, 200])))
    if t == F.TYPE_BYTES:
        return rand.randbytes(rand.choice([0, 1, 7, 130]))
    if t == F.TYPE_ENUM:
        return rand.choice([v.number for v in fd.enum_type.values] + [77, -5])
    return number(64 if "64" in F.Type.Name(t) else 32, "UINT" not in F.Type.Name(t) and "_FIXED" not in F.Type.Name(t))


def fill(m, chance, deep=0):
    for fd in m.DESCRIPTOR.fields:
        if rand.random() > chance or (deep > 2 and fd.message_type):
            continue
        entry = fd.message_type and fd.message_type.GetOptions().map_entry
        if entry:
            for _ in range(rand.randint(1, 3)):
                k = value(fd.message_type.fields_by_name["key"])
                v = fd.message_type.fields_by_name["value"]
                if v.message_type:
                    fill(getattr(m, fd.name)[k], chance / 2, deep + 1)
                    getattr(m, fd.name)[k].SetInParent()
                else:
                    getattr(m, fd.name)[k] = value(v)
        elif fd.is_repeated if hasattr(fd, "is_repeated") else fd.label == F.LABEL_REPEATED:
            for _ in range(rand.choice([1, 2, 5])):
                if fd.message_type:
                    fill(getattr(m, fd.name).add(), chance / 2, deep + 1)
                else:
                    getattr(m, fd.name).append(value(fd))
        elif fd.message_type:
            getattr(m, fd.name).SetInParent()
            fill(getattr(m, fd.name), chance / 2, deep + 1)
        else:
            setattr(m, fd.name, value(fd))


def strange_entry(m):
    return any(u.field_number in (41, 42, 43) and u.wire_type == 2 for u in unknown_fields.UnknownFieldSet(m))


out, seen = [], set()


def add(cls, data):
    if data in seen:
        return
    seen.add(data)
    try:
        m = cls.FromString(data)
        strange = strange_entry(m)
        # maps in the order of their keys are only the same when they arrive like that
        m.DiscardUnknownFields()
        want = m.SerializeToString(deterministic=True).hex()
        # Left out: the bits of a NaN need not survive, and Google drops a whole entry
        # of a map when there is something unknown in it.
        if "nan" in str(m) or strange:
            return
    except Exception:
        want = "-"
    out.append(f"{cls.DESCRIPTOR.name} {data.hex()} {want}")


def make(cls, chance):
    m = cls()
    fill(m, chance)
    if cls is Old:
        m.part.SetInParent()
        m.id = number(32, True)
    return m.SerializeToString(deterministic=True)


def varint(n):
    o = b""
    while n > 127:
        o += bytes([n % 128 + 128])
        n //= 128
    return o + bytes([n])


for i in range(130):
    add(Everything, make(Everything, rand.choice([0.05, 0.15, 0.5])))
for i in range(25):
    add(Old, make(Old, 0.6))
add(Everything, b"")
add(Old, b"")
# one after the other: single fields replace, lists and messages grow together
for i in range(30):
    a, b = make(Everything, 0.2), make(Everything, 0.2)
    if not any(k in a + b for k in (b"\xca\x02", b"\xd2\x02", b"\xda\x02")):  # maps would come out in another order
        add(Everything, a + b)
key = lambda n, way: varint(n * 8 + way)
odd = {
    "unpacked where packed is usual": key(21, 0) + b"\x01" + key(21, 0) + b"\x02",
    "both ways": key(21, 0) + b"\x01" + key(21, 2) + b"\x02\x05\x06" + key(21, 0) + b"\x07",
    "packed where it is not": key(26, 2) + b"\x02\x03\x04",
    "another way of writing: skipped": key(3, 5) + b"\1\2\3\4" + key(14, 0) + b"\5",
    "unknown fields": key(90, 0) + b"\xff\x01" + key(91, 1) + b"12345678" + key(92, 2) + b"\3abc" + key(93, 5) + b"1234" + key(3, 0) + b"\7",
    "unknown group": key(90, 3) + key(1, 0) + b"\1" + key(2, 3) + key(2, 4) + key(90, 4) + key(3, 0) + b"\7",
    "group ends wrongly": key(90, 3) + key(91, 4),
    "group never ends": key(90, 3) + key(1, 0) + b"\1",
    "end of no group": key(90, 4),
    "way 6": key(90, 6), "way 7": key(3, 7),
    "field 0": b"\x00\x01", "field 0, length": b"\x02\x01a",
    "long zero": key(3, 0) + b"\x80\x80\x80\x80\x80\x80\x80\x80\x80\x00",
    "eleven bytes": key(3, 0) + b"\x80" * 10 + b"\x00",
    "int32 cut to 32 bits": key(3, 0) + varint(2**40 + 5) + key(5, 0) + varint(2**35 + 9) + key(7, 0) + varint(2**33 + 3),
    "bool of 2**40": key(13, 0) + varint(2**40), "bool twice": key(13, 0) + b"\1" + key(13, 0) + b"\0",
    "oneof: the last one": key(51, 2) + b"\1a" + key(52, 0) + b"\5", "oneof: messages grow together": key(53, 2) + b"\3\x0a\1x" + key(53, 2) + b"\2\x18\5",
    "oneof: not with another between": key(53, 2) + b"\3\x0a\1x" + key(52, 0) + b"\1" + key(53, 2) + b"\2\x18\5",
    "map without value": key(41, 2) + b"\3\x0a\1k", "map without key": key(41, 2) + b"\2\x10\5", "map: last key": key(41, 2) + b"\5\x0a\1k\x10\1" + key(41, 2) + b"\5\x0a\1k\x10\2",
    "map value upside down": key(41, 2) + b"\5\x10\1\x0a\1k",
    "bad text": key(14, 2) + b"\2\xc3\x28", "bad text in bytes": key(15, 2) + b"\2\xc3\x28", "bad text in a list": key(23, 2) + b"\1\xff",
    "packed that breaks off": key(21, 2) + b"\2\x01\x80", "packed doubles of 9 bytes": key(22, 2) + b"\x09123456789",
    "length too large": key(14, 2) + b"\5ab", "length of 5 GB": key(14, 2) + varint(5 * 10**9) + b"ab", "length below zero": key(14, 2) + b"\xff" * 9 + b"\1ab",
}
deep = b""
for i in range(90):  # Inner.outer and Everything.inner in turn
    deep = key(2, 2) + varint(len(deep)) + deep if i % 2 else key(60, 2) + varint(len(deep)) + deep
odd["90 deep"] = key(60, 2) + varint(len(deep)) + deep
for i in range(40):
    deep = key(2, 2) + varint(len(deep)) + deep if i % 2 else key(60, 2) + varint(len(deep)) + deep
odd["130 deep"] = key(60, 2) + varint(len(deep)) + deep
for data in odd.values():
    add(Everything, data)
# damaged ones
for i in range(450):
    a = bytearray(make(Everything, 0.15))
    if not a:
        continue
    how = rand.random()
    if how < 0.4:
        a = a[:rand.randrange(len(a))]
    elif how < 0.8:
        a[rand.randrange(len(a))] = rand.getrandbits(8)
    else:
        del a[rand.randrange(len(a))]
    add(Everything, bytes(a))
(here / "vectors.txt").write_text("\n".join(out) + "\n", newline="\n")
print(len(out), "messages,", sum(o.endswith(" -") for o in out), "of them broken,", (here / "vectors.txt").stat().st_size, "bytes")
