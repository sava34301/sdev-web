export const LANGUAGE_SHOWCASE = [
  { id:'records', title:'Records & choices', description:'Give your data a shape. Handle every possibility.', doc:'records', code:`#!sdev v2
record Player deriving show
  name is text
  score is number
end
set player to Player("Ada", 42)
say player.name
say player.score`, output:['Ada','42'] },
  { id:'match', title:'Match every case', description:'Readable decisions with checked alternatives.', doc:'records', code:`#!sdev v2
choice Delivery
  Arrived with name: text
  Waiting
end
set status to Arrived("Ada")
match status
  Arrived name -> say "Hello, " + name
  Waiting -> say "Not yet"
end`, output:['Hello, Ada'] },
  { id:'generics', title:'Generics that make sense', description:'One function. Numbers, words, and more.', doc:'records', code:`#!sdev v2
to biggest of T with xs: list of T returns maybe T where T can order
  if length(xs) is 0
    return None
  end
  set best to xs[0]
  for each x in xs
    if x > best
      set best to x
    end
  end
  return Some(best)
end
say biggest([3, 9, 4])
say biggest(["pear", "zebra", "fig"])`, output:['Some(9)','Some(zebra)'] },
  { id:'traits', title:'Types with boundaries', description:'State what a value means, not just its kind.', doc:'records', code:`#!sdev v2
type Age is number where it >= 0 and it <= 150
trait Speak
  to speak with self returns text
end
implement Speak for Age
  to speak with self
    return f"aged {self}"
  end
end
set age to Age(12)
say age.speak()`, output:['aged 12'] },
];
export const LANGUAGE_LIBRARIES = [
  ['Records, tests & safety','records','Choices, match, services, ownership, channels and tests'],
  ['Cortex','cortex','Typed, effect-checked programs'],
  ['HTTP & WebSockets','http','Connect programs and services'], ['gRPC','grpc','Typed service communication'],
  ['Crypto & JWT','crypto','Cryptography and authentication'], ['Compression & archives','compression','ZIP, TAR, Brotli and more'],
  ['Windows & pictures','windows','Interfaces and drawing'], ['Whole-list math','whole-lists','Calculate with entire lists'],
];
