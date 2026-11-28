import { useState } from 'react';
import { Sparkles, Code2, Palette, Cpu, Box, Layers, Globe, Monitor, Usb, ChevronDown } from 'lucide-react';

interface ExampleCodeProps {
  onSelect: (code: string, name?: string) => void;
}

export interface ExampleEntry {
  name: string;
  fileName: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  category: 'basics' | 'v2' | 'algorithms' | 'graphics' | '3d' | 'ui' | 'web' | 'hardware';
  code: string;
}

export const EXAMPLES: ExampleEntry[] = [
  { name: 'Hello World', fileName: 'hello.sdev', description: 'Speak to console output', icon: Sparkles, category: 'basics', code: `// Welcome to sdev!\nspeak("Hello, World!")` },
  { name: 'Variables & Types', fileName: 'variables.sdev', description: 'forge, be, and morph()', icon: Code2, category: 'basics', code: `forge name be "sdev"\nforge version be 2.0\nspeak("Welcome to " + name + " v" + morph(version, "text"))` },
  { name: 'Functions & Closures', fileName: 'functions.sdev', description: 'conjure & higher-order lambdas', icon: Code2, category: 'basics', code: `conjure greet(who) ::\n  yield "Hello, " + who + "!"\n;;\n\nspeak(greet("Workshop"))\n\nforge nums be [1, 2, 3, 4, 5]\nspeak("Squares:", each(nums, x -> x * x))` },
  { name: 'Loops & Ranges', fileName: 'loops.sdev', description: 'cycle and iterate blocks', icon: Code2, category: 'basics', code: `forge i be 1\ncycle i <= 5 ::\n  speak("Count: " + morph(i, "text"))\n  i be i + 1\n;;` },
  { name: 'Lists & Pipelines', fileName: 'lists.sdev', description: 'gather, weave, sift, fold', icon: Code2, category: 'basics', code: `forge fruits be ["apple", "banana", "cherry"]\nspeak("Fruits: " + weave(fruits, ", "))\ngather(fruits, "mango")\nspeak("Added mango: " + weave(fruits, ", "))\nspeak("Total: " + morph(measure(fruits), "text"))` },
  { name: 'v2 Prism Quickstart', fileName: 'prism-quickstart.sdev', description: 'Self-hosted v2 English syntax', icon: Sparkles, category: 'v2', code: `#!sdev v2\nto factorial with n\n  if n <= 1\n    return 1\n  end\n  return n * factorial(n - 1)\nend\n\nfor each k in [3, 5, 7]\n  say str(k) + "! = " + str(factorial(k))\nend` },
  { name: 'v2 Records & Loops', fileName: 'prism-records.sdev', description: 'Self-hosted WASM seed execution', icon: Sparkles, category: 'v2', code: `#!sdev v2\nset items to [10, 25, 40, 55]\nset sum to 0\nfor each x in items\n  set sum to sum + x\nend\nsay "Items sum to " + str(sum)` },
  { name: 'Fibonacci', fileName: 'fibonacci.sdev', description: 'Recursive sequence generator', icon: Cpu, category: 'algorithms', code: `conjure fib(n) ::\n  ponder n <= 1 :: yield n ;;\n  yield fib(n - 1) + fib(n - 2)\n;;\n\nforge i be 0\ncycle i < 10 ::\n  speak("fib(" + morph(i, "text") + ") = " + morph(fib(i), "text"))\n  i be i + 1\n;;` },
  { name: 'FizzBuzz', fileName: 'fizzbuzz.sdev', description: 'ponder / otherwise branching', icon: Cpu, category: 'algorithms', code: `conjure fizzbuzz(n) ::\n  ponder n % 15 equals 0 :: yield "FizzBuzz" ;;\n  otherwise ponder n % 3 equals 0 :: yield "Fizz" ;;\n  otherwise ponder n % 5 equals 0 :: yield "Buzz" ;;\n  otherwise :: yield morph(n, "text") ;;\n;;\n\nforge i be 1\ncycle i <= 20 ::\n  speak(fizzbuzz(i))\n  i be i + 1\n;;` },
  { name: 'Prime Sieve', fileName: 'primes.sdev', description: 'Trial division prime finder', icon: Cpu, category: 'algorithms', code: `conjure isPrime(n) ::\n  ponder n < 2 :: yield nope ;;\n  forge i be 2\n  cycle i * i <= n ::\n    ponder n % i equals 0 :: yield nope ;;\n    i be i + 1\n  ;;\n  yield yep\n;;\n\nforge num be 1\ncycle num <= 30 ::\n  ponder isPrime(num) :: speak(morph(num, "text") + " is prime") ;;\n  num be num + 1\n;;` },
  { name: 'Turtle Spiral', fileName: 'turtle-spiral.sdev', description: '2D turtle vector spiral', icon: Palette, category: 'graphics', code: `canvas(400, 400)\nclear("#0e100f")\nturtle()\n\nforge i be 0\ncycle i < 200 ::\n  pencolor(hue(110 + (i * 0.7) % 80, 85, 58))\n  forward(i * 0.5)\n  right(25)\n  i be i + 1\n;;` },
  { name: 'Turtle Botanical', fileName: 'turtle-flower.sdev', description: '12-petal geometric rosette', icon: Palette, category: 'graphics', code: `canvas(400, 400)\nclear("#0e100f")\nturtle()\npenwidth(2)\n\nconjure petal() ::\n  forge j be 0\n  cycle j < 30 :: forward(2)\n    right(6)\n    j be j + 1 ;;\n  forge k be 0\n  cycle k < 30 :: forward(2)\n    right(6)\n    k be k + 1 ;;\n;;\n\nforge i be 0\ncycle i < 12 ::\n  pencolor(hue(80 + i * 12, 80, 58))\n  petal()\n  right(30)\n  i be i + 1\n;;` },
  { name: 'Shapes Poster', fileName: 'shapes-poster.sdev', description: 'Stars, polygons, circles & type', icon: Palette, category: 'graphics', code: `canvas(400, 400)\nclear("#f6f4ef")\n\nfill("#125b42")\nnoStroke()\ncircle(110, 120, 64)\n\nfill("#c8ff29")\nstroke("#12151a", 2)\nrect(210, 64, 120, 110, 12)\n\nfill("#d95d39")\nnoStroke()\ntriangle(120, 230, 200, 340, 40, 340)\n\nfill("#12151a")\nstar(280, 285, 48, 22, 6)\n\nfill("#12151a")\ntext("PAPER & INK STUDIO", 96, 384, 16)` },
  { name: 'Spirograph', fileName: 'spirograph.sdev', description: 'Parametric hypotrochoid', icon: Palette, category: 'graphics', code: `canvas(400, 400)\nclear("#0e100f")\nturtle()\npenwidth(1)\n\nforge R be 105\nforge r be 63\nforge d be 82\n\nforge t be 0\ncycle t < 2160 ::\n  forge angle be t * PI / 180\n  forge x be 200 + (R - r) * cos(angle) + d * cos((R - r) / r * angle)\n  forge y be 200 + (R - r) * sin(angle) + d * sin((R - r) / r * angle)\n  pencolor(hue(120 + (t / 18) % 65, 85, 60))\n  ponder t equals 0 :: penup()\n    goto(x, y)\n    pendown() ;;\n  otherwise :: goto(x, y) ;;\n  t be t + 3\n;;` },
  { name: '3D Wireframe Cube', fileName: 'cube-3d.sdev', description: 'Perspective matrix projection', icon: Box, category: '3d', code: `canvas(400, 400)\nclear("#0e100f")\n\nforge vertices be [\n  [-55, -55, -55], [55, -55, -55], [55, 55, -55], [-55, 55, -55],\n  [-55, -55, 55], [55, -55, 55], [55, 55, 55], [-55, 55, 55]\n]\nforge edges be [\n  [0, 1], [1, 2], [2, 3], [3, 0],\n  [4, 5], [5, 6], [6, 7], [7, 4],\n  [0, 4], [1, 5], [2, 6], [3, 7]\n]\nforge angleX be 0.5\nforge angleY be 0.7\n\nconjure project(v) ::\n  forge x2 be v[0] * cos(angleY) - v[2] * sin(angleY)\n  forge z2 be v[0] * sin(angleY) + v[2] * cos(angleY)\n  forge y2 be v[1] * cos(angleX) - z2 * sin(angleX)\n  forge z3 be v[1] * sin(angleX) + z2 * cos(angleX)\n  forge scale be 220 / (z3 + 300)\n  yield [200 + x2 * scale, 200 + y2 * scale]\n;;\n\nstroke("#2bd495", 2)\nforge i be 0\ncycle i < measure(edges) ::\n  forge e be edges[i]\n  forge p1 be project(vertices[e[0]])\n  forge p2 be project(vertices[e[1]])\n  line(p1[0], p1[1], p2[0], p2[1])\n  i be i + 1\n;;\n\nfill("#c8ff29")\nnoStroke()\nforge j be 0\ncycle j < measure(vertices) ::\n  forge p be project(vertices[j])\n  circle(p[0], p[1], 4)\n  j be j + 1\n;;` },
  { name: '3D Fibonacci Sphere', fileName: 'sphere-3d.sdev', description: 'Golden-angle point cloud', icon: Layers, category: '3d', code: `canvas(400, 400)\nclear("#0e100f")\n\nforge radius be 110\nforge rotY be 0.5\nforge points be 220\nforge phi be (1 + root(5)) / 2\n\nnoStroke()\nforge i be 0\ncycle i < points ::\n  forge y be 1 - (i / (points - 1)) * 2\n  forge radiusAtY be root(1 - y * y)\n  forge theta be 2 * PI * i / phi\n  forge x be cos(theta) * radiusAtY * radius\n  forge z be sin(theta) * radiusAtY * radius\n  forge xRot be x * cos(rotY) - z * sin(rotY)\n  forge zRot be x * sin(rotY) + z * cos(rotY)\n  forge depth be (zRot + radius) / (radius * 2)\n  fill(hue(135 - depth * 55, 85, 25 + depth * 60))\n  circle(200 + xRot, 200 + y * radius, 1.8 + depth * 2.8)\n  i be i + 1\n;;` },
  { name: 'Desktop UI Window', fileName: 'desktop-ui.sdev', description: 'Native widget toolkit in APP tab', icon: Monitor, category: 'ui', code: `window("Converter Utility", 420, 300)\nui_set("celsius", 22)\nui_set("result", "22 °C = 71.6 °F")\n\nheading("Temperature Lab", 2)\nlabel({ bind: "result" })\nslider({ bind: "celsius", min: -20, max: 60, step: 1 })\nrow(() -> ::\n  button("Convert to °F", () -> ::\n    forge c be ui_get("celsius")\n    forge f be round((c * 9 / 5 + 32) * 10) / 10\n    ui_set("result", morph(c, "text") + " °C = " + morph(f, "text") + " °F")\n    speak("Converted:", ui_get("result"))\n  ;;)\n  button("Reset 20°C", () -> ::\n    ui_set("celsius", 20)\n    ui_set("result", "20 °C = 68 °F")\n  ;;, { variant: "outline" })\n;;)` },
  { name: 'Reactive Web Counter', fileName: 'web-counter.sdev', description: 'HTML + CSS + JS in WEB tab', icon: Globe, category: 'web', code: `page("sdev Web Studio", { theme: "sdev-dark" })\n  web_state({ count: 0 })\n\n  div({ class: "max-w-xl mx-auto p-6" }, () -> ::\n    div({ class: "card text-center" }, () -> ::\n      span("HTML + CSS + JS in sdev", { class: "pill mb-4" })\n      h1("Reactive Web Counter", { class: "text-3xl mb-2" })\n      p("Client handlers compile directly from sdev to JavaScript.", { class: "text-muted-foreground text-sm mb-6" })\n      div("0", { id: "counter", bind: "count", class: "text-5xl font-display text-primary mb-6" })\n      div({ class: "flex justify-center gap-3" }, () -> ::\n        button("-1", () -> :: state_set("count", state_get("count") - 1) ;;, { class: "btn btn-outline" })\n        button("Reset", () -> :: state_set("count", 0) ;;, { class: "btn btn-secondary" })\n        button("+1", () -> :: state_set("count", state_get("count") + 1) ;;, { class: "btn btn-primary" })\n      ;;)\n    ;;)\n  ;;)\nendpage()` },
  { name: 'Arduino Blink + Serial', fileName: 'uno-blink.sdev', description: 'Transpiles to C++ & runs in Simulator', icon: Usb, category: 'hardware', code: `board "uno" {\n  conjure setup() {\n    pin 13 be output\n    serial begin 9600\n  }\n  conjure loop() {\n    pin 13 write high\n    serial println "LED ON"\n    wait 500\n    pin 13 write low\n    serial println "LED OFF"\n    wait 500\n  }\n}` },
];

export const EXAMPLE_CATEGORIES = [
  { key: 'basics', label: 'Basics', icon: Sparkles },
  { key: 'v2', label: 'v2 Prism', icon: Sparkles },
  { key: 'algorithms', label: 'Algorithms', icon: Cpu },
  { key: 'graphics', label: '2D Canvas', icon: Palette },
  { key: '3d', label: '3D Math', icon: Box },
  { key: 'ui', label: 'UI App', icon: Monitor },
  { key: 'web', label: 'Web DSL', icon: Globe },
  { key: 'hardware', label: 'Hardware', icon: Usb },
] as const;

export function ExampleCode({ onSelect }: ExampleCodeProps) {
  const [expanded, setExpanded] = useState<string | null>('basics');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLE_CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const count = EXAMPLES.filter((e) => e.category === cat.key).length;
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => setExpanded(expanded === cat.key ? null : cat.key)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors text-xs font-mono ${
                expanded === cat.key
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-card hover:border-foreground/30 text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3 h-3" />
              {cat.label}
              <span className="opacity-50">({count})</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${expanded === cat.key ? 'rotate-180' : ''}`} />
            </button>
          );
        })}
      </div>

      {expanded && (
        <div className="grid grid-cols-1 gap-1.5 pt-1">
          {EXAMPLES.filter((e) => e.category === expanded).map((example) => {
            const Icon = example.icon;
            return (
              <button
                key={example.name}
                type="button"
                onClick={() => onSelect(example.code, example.fileName)}
                className="flex items-start gap-2.5 px-3 py-2 rounded-md border border-border/60 bg-card/70 hover:border-primary/50 hover:bg-muted/30 transition-colors text-left"
              >
                <Icon className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-mono font-medium text-foreground truncate">{example.name}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{example.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
