import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Variable, Wand2, GitBranch, Calculator, ArrowRight, Wrench, Sparkles, Globe, Plus, ShieldCheck } from 'lucide-react';

interface LanguageReferenceProps {
  onInsertSnippet?: (code: string) => void;
}

const REFERENCE = [
  {
    title: 'sdev Cortex — Typed & Effect-Checked',
    icon: ShieldCheck,
    snippet: `#!sdev cortex\n\nfn greet(who: text) -> text {\n  return "Hello, {who}!"\n}\n\nfn main() -> Result[none] effects [io] {\n  print(greet("Cortex"))\n  return Ok(none)\n}\n`,
    content: `Add \`#!sdev cortex\` on line 1 for boundary types, \`Result[T]\` with \`?\`, and enforced \`effects [...]\`:
\`\`\`
#!sdev cortex

schema Score {
  name: text
  pts: int
}

fn load_pts(s: text) -> Result[int] {
  if !is_digits(s) {
    return Err(Error { code: "E_PARSE", message: "bad int" })
  }
  return Ok(to_int(s))
}

fn main() -> Result[none] effects [io] {
  let n = load_pts("42")?
  print("points: {n}")
  return Ok(none)
}
\`\`\``,
  },
  {
    title: 'v2 "Prism" — Self-Hosted Syntax',
    icon: Sparkles,
    snippet: `#!sdev v2\nto greet with who\n  say "hi " + who\nend\ngreet("world")\n`,
    content: `Add \`#!sdev v2\` on line 1 to run on the self-hosted compiler:
\`\`\`
say "hello"
set age to 21
if age >= 18
  say "adult"
end
for each n in range(5)
  say n
end
to greet with who
  say "hi " + who
end
\`\`\``,
  },
  {
    title: 'Variables (v1 Classic)',
    icon: Variable,
    snippet: `forge count be 10\ncount be count + 5\nspeak(count)\n`,
    content: `Declare with \`forge ... be\`, reassign with \`be\`:
\`\`\`
forge x be 10
forge name be "sdev"
x be 20
\`\`\``,
  },
  {
    title: 'Functions & Lambdas',
    icon: Wand2,
    snippet: `conjure add(a, b) ::\n  yield a + b\n;;\nspeak(add(3, 4))\n`,
    content: `Define with \`conjure ... :: ... ;;\` and return with \`yield\`:
\`\`\`
conjure add(a, b) ::
  yield a + b
;;
\`\`\`
**Lambdas:** \`(x) -> x * 2\``,
  },
  {
    title: 'Control Flow & Loops',
    icon: GitBranch,
    snippet: `iterate item through [1, 2, 3] ::\n  ponder item > 1 :: speak(item) ;;\n;;\n`,
    content: `**ponder** (if) · **otherwise** (else) · **cycle** (while) · **iterate** (for-each)
\`\`\`
ponder x > 10 :: speak("big") ;;
otherwise :: speak("small") ;;

cycle x < 10 :: x be x + 1 ;;

iterate item through myList :: speak(item) ;;
\`\`\``,
  },
  {
    title: 'Operators & Pipes',
    icon: Calculator,
    snippet: `forge res be [1, 2, 3, 4] |> each(x -> x * 2) |> sift(x -> x > 4)\nspeak(res)\n`,
    content: `**Math:** \`+\`, \`-\`, \`*\`, \`/\`, \`%\`, \`^\` (power)
**Compare:** \`equals\`, \`differs\`, \`<\`, \`>\`, \`<=\`, \`>=\`
**Logic:** \`also\` (and), \`either\` (or), \`isnt\` (not)
**Pipe:** \`nums |> each(x -> x * 2) |> sift(x -> x > 5)\``,
  },
  {
    title: 'Core Built-in Functions',
    icon: Wrench,
    snippet: `forge items be ["alpha", "beta", "gamma"]\nspeak(weave(each(items, upper), " · "))\n`,
    content: `**Output:** \`speak()\`, \`whisper()\`, \`shout()\`
**Type:** \`essence()\`, \`morph(v, "text" | "num")\`
**Lists:** \`measure()\`, \`gather()\`, \`pluck()\`, \`each()\`, \`sift()\`, \`fold()\`
**Text:** \`upper()\`, \`lower()\`, \`trim()\`, \`shatter()\`, \`weave()\`
**Math:** \`magnitude()\`, \`root()\`, \`ground()\`, \`elevate()\`, \`clamp()\`, \`lerp()\`
**JSON:** \`etch()\`, \`unetch()\``,
  },
  {
    title: 'Web DSL (HTML / CSS / JS)',
    icon: Globe,
    snippet: `page("Demo", { theme: "sdev-dark" })\n  h1("Hello Web")\n  p("Rendered live in the WEB preview tab.")\nendpage()\n`,
    content: `Build reactive pages rendered in the **WEB** dock tab:
**Page:** \`page("Title")\` … \`endpage()\`
**Elements:** \`h1()\`, \`p()\`, \`div()\`, \`button()\`, \`tag("section.hero")\`
**State:** \`web_state({ count: 0 })\`, \`state_get()\`, \`state_set()\`
**Styles:** \`style(".card", { padding: 24, borderRadius: 12 })\``,
  },
  {
    title: 'Blocks, Literals & Constants',
    icon: ArrowRight,
    content: `**Blocks:** \`::\` opens, \`;;\` closes
**Booleans:** \`yep\` / \`nope\` · **Null:** \`void\`
**Constants:** \`PI\`, \`TAU\`, \`E\`, \`INFINITY\`
**Syntax-Free Mode:** Write natural pseudocode or \`!#ai\` and the understander canonicalizes it automatically.`,
  },
];

export function LanguageReference({ onInsertSnippet }: LanguageReferenceProps) {
  return (
    <div className="rounded-lg border border-border/60 bg-card/60 overflow-hidden">
      <Accordion type="single" collapsible defaultValue="item-0" className="px-2.5">
        {REFERENCE.map((item, i) => {
          const Icon = item.icon;
          return (
            <AccordionItem key={i} value={`item-${i}`} className="border-border/40">
              <AccordionTrigger className="text-xs py-2.5 hover:no-underline group">
                <div className="flex items-center gap-2.5 text-left">
                  <div className="w-5 h-5 rounded bg-muted flex items-center justify-center shrink-0">
                    <Icon className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                  <span className="font-mono font-medium text-xs text-foreground">{item.title}</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="text-xs text-muted-foreground pb-3 pl-7 space-y-2">
                <div className="space-y-1">
                  {item.content.split('\n').map((line, j) => {
                    if (line.startsWith('```')) return null;
                    if (line.startsWith('**') && line.includes('**')) {
                      const parts = line.split('**');
                      return (
                        <p key={j} className="my-0.5 text-[11px] leading-relaxed">
                          <strong className="text-primary font-mono">{parts[1]}</strong>
                          <span>{parts[2]}</span>
                        </p>
                      );
                    }
                    if (line.trim()) {
                      return (
                        <code key={j} className="block px-2 py-1 bg-background/80 border border-border/40 rounded text-[11px] font-mono text-foreground/85">
                          {line}
                        </code>
                      );
                    }
                    return null;
                  })}
                </div>
                {onInsertSnippet && item.snippet && (
                  <button
                    type="button"
                    onClick={() => onInsertSnippet(item.snippet!)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 text-[10px] font-mono transition-colors"
                  >
                    <Plus className="w-3 h-3" /> Insert Snippet
                  </button>
                )}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
    </div>
  );
}
