# Outreach & funding plan — December 2026

Goal: get **real users** (people who write programs in sdev every week) and a few **contributors**, then use that traction to get **funding**. The order matters. Most funders ask "who uses this?" first.

---

## 0. Fix these blockers first (about one evening)

| Blocker | Why it matters | Fix |
| --- | --- | --- |
| ~~No LICENSE file~~ (done: GPL-3.0, required by NOIT) | Legally, nobody may reuse or contribute to the code. NLnet requires a recognised open-source license, and so does almost every other funder. | Add `LICENSE`. Apache-2.0 or MIT are the usual choices for a language; GPL-3.0 if you want forks to stay open. |
| ~~No CONTRIBUTING.md~~ (done 12 Dec; issue drafts in `good-first-issues.md`, `.github/FUNDING.yml` added) | Would-be contributors don't know where to start. | Add one: how to run `npm run dev`, how to run tests, how to submit a PR, and where to talk. |
| **No "good first issue" list** | Contributors join through small, well-scoped tasks. | Open 10–15 GitHub issues labelled `good first issue`. Ideas: translate keywords into a new spoken language, add examples, write docs pages, add an Arduino example, port one builtin to the Python interpreter. |
| **No public place to talk** | Users who get stuck leave silently. | Turn on GitHub Discussions (free), and optionally a Discord server. Link both from the site and README. |
| **README leads with internals** | "WASI 0.2 components, PE32+ emitters…" scares beginners and teachers. | Put a 10-second pitch, a GIF of the IDE, and one "Try it now → web.sdev.codes/ide" button at the very top. |
| **No `funding.json`** | FLOSS/fund requires it and other funders read it. | Add one from the spec at fundingjson.org, plus GitHub Sponsors (see §2). |

---

## 1. Finding real users

sdev tries to be everything at once (beginner language, self-hosting compiler, ML stdlib, Arduino, causal engine). **Pick one audience for the next 3 months.** The strongest, least crowded one is:

> **Teachers and students who want to learn programming in their own language**, starting with Bulgarian, plus the Arduino simulator for robotics clubs.

Almost no other language lets a 12-year-old write `кажи "здравей"` and run it on a simulated Arduino in the browser. That is your hook.

### Channels, in priority order

1. **Bulgarian schools and teachers (highest value).** Email IT teachers and robotics/coding clubs directly. Offer a free 45-minute online or in-person class. One teacher using sdev with 25 students is worth more than 1,000 Hacker News upvotes. Look for Facebook groups for Bulgarian IT teachers, plus CoderDojo Bulgaria and the local Code Week ambassadors.
2. **EU Code Week (October each year).** Register a sdev workshop as a Code Week event. It's free and it puts sdev on the official map.
3. **r/ProgrammingLanguages.** The audience is small but expert and supportive of new languages. Lead with the self-hosting compiler and the dialect system, which are what that crowd finds interesting.
4. **Show HN.** Your July launch kit is in `launch/`. If that launch got little attention, you may post a new Show HN about a *specific* new thing, such as "Show HN: Write code in any spoken language, compile it to a native .exe". Don't repost the same thing.
5. **r/arduino and r/learnprogramming.** Post only a concrete demo (a GIF of a blink sketch written in plain words running in the simulator), never a pitch.
6. **Dev.to, Hashnode and a Bulgarian dev community (e.g. dev.bg).** Write one technical blog post per month, for example "How I made a compiler compile itself" or "Designing keywords for 26 languages".
7. **Short videos (YouTube Shorts, TikTok, Reels).** 30-second screen recordings: "Programming in Bulgarian", "From plain English to a native .exe". You already have a `remotion-pitch/` project to build these.

### Measure it
Each week, track: weekly active programmers, programs run, returning users, GitHub stars, and Discussions posts. Funders will ask for these numbers.

---

## 2. Funding sources (checked 7 Dec 2026)

| Source | Amount | Fit for sdev now | Next step |
| --- | --- | --- | --- |
| **NLnet open calls** (Restack, CodeSupply, or the general "Other" call), nlnet.nl/propose | €5k–€50k for a first grant; individuals may apply | **Possible but uncertain.** The current calls are aimed at internet infrastructure and software supply chains, not education. Restack excludes most AI projects, so pitch the deterministic toolchain, not the AI understander. | Next deadline **3 Jan 2027, 12:00 CET**, and then every odd month. You need a license first. **NLnet requires that proposals be written by humans, not AI**, so write it yourself (outline in §3). |
| **GitHub Sponsors** | Small, recurring | Yes, and it's easy | Enable it on your GitHub profile and add `.github/FUNDING.yml`. |
| **Open Collective** | Small, transparent | Yes | Useful if schools or companies want to pay invoices. |
| **FLOSS/fund** (Zerodha), floss.fund | $10k–$100k per year | **Not yet.** It focuses on existing, widely used projects. | Publish `funding.json` now and apply once you have real usage numbers. Applications are reviewed quarterly. |
| **EU Code Week grassroots grants** | Small (Code Week caps cumulative grants at €10k per organisation) | Funds coding *activities*, not language development. Only legal entities (schools, NGOs, clubs) can apply. | Partner with a school or NGO that runs sdev workshops and let them apply. Watch for the 2027 rounds. |
| **Bulgarian national programmes and awards** (e.g. the John Atanasoff award you already prepared for, national innovation and science funds) | Varies | Good fit for the education angle and your local story | Check current calls on the official sites. I haven't verified any dates here. |
| **Local sponsors** (Bulgarian IT companies, e.g. through their education/CSR programs) | €500–€10k, or hosting/AI credits | Good fit if you have school pilots to show | Email their CSR or education teams once one or two schools are using sdev. |

### Added 12 Dec 2026

| Source | Amount | Fit for sdev now | Next step |
| --- | --- | --- | --- |
| **Emergent Ventures** (Mercatus Center), mercatus.org/emergentventures | Undisclosed; often a few thousand dollars | **Good.** It funds individuals aged 13+, has backed teenagers, and needs no organisation or user numbers. | Write a proposal of up to 1,500 words about you and sdev. Applications are rolling. |
| **Hack Club** (YSWS challenges, HCB), hackclub.com | Small grants, hardware, event travel | **Only for hand-written parts.** It's for teens, and projects must be open source, but it **rejects work done by AI**. The `AI/` history makes the core repo a poor fit. | Join the community to find users and co-builders. Enter only challenges you build yourself. |

Also not a fit: the GitHub Secure Open Source Fund, which picks critical, widely used projects.

Not a fit right now: Sovereign Tech Agency (critical infrastructure only), Prototype Fund (German residents only), and Google Summer of Code (needs an established org with mentors; consider it once you have regular contributors).

**Funding ≠ users.** Grants mostly pay for *specific deliverables*. Write each application around a concrete milestone, such as "Python runtime reads `!#ai` files" or "teacher curriculum + classroom mode in 5 languages", not "keep developing sdev".

---

## 3. NLnet proposal: your outline (write the text yourself)

NLnet asks for human-written proposals. Use these headings and fill each one in your own words:

1. **Abstract:** what sdev is, in 3 sentences, and who it's for.
2. **Relevant experience:** 2,100+ commits since Jan 2025, a self-hosting compiler, a shipped IDE, CLI, VS Code extension and desktop app.
3. **Requested amount and budget:** break it into tasks × hours × your hourly rate. Keep a first request around €20k–€30k.
4. **Milestones:** 3–5 concrete deliverables with tests, e.g. the native backend reaching full parity with the 209-feature audit, reproducible builds of the self-hosted compiler, and docs/translations.
5. **Comparison with existing efforts:** Scratch, Hedy (another multilingual teaching language, so expect reviewers to ask), Python and Quorum. Say clearly what sdev does that they don't.
6. **Technical challenges:** the self-hosting fixed point, dual-runtime parity, and zero-host native code generation.
7. **Ecosystem:** who uses it now and how you'll reach more users (§1).

---

## 4. Ready-to-adapt drafts

### 4a. Teacher outreach email (English; translate to Bulgarian in your own voice)

**Subject:** A free programming language your students can write in Bulgarian

Hi [name],

I'm Sava, the developer of sdev, a free programming language that runs in the browser with nothing to install. Students can write code in Bulgarian (or 25 other languages). For example:

```
кажи "Здравей, свят!"
```

It also includes a simulator for 30 Arduino boards, so a class can build robotics projects without hardware.

I'd love to run a free 45-minute lesson with your class, online or in person, and hear what works and what doesn't. Your feedback would directly shape the language.

Try it here: https://web.sdev.codes/ide

Would a session in [month] suit you?

Sava

### 4b. r/ProgrammingLanguages post

**Title:** sdev: a self-hosting language with deterministic "personal dialects" (write it in any spoken language or your own syntax)

Body: 3 short paragraphs.
1. What it is, plus a 6-line code sample in v2 Prism and the same program in Bulgarian.
2. The interesting technical part: the compiler written in sdev reaches a byte-identical fixed point, runs on a WASM seed VM with 64-bit integers, and emits libc-free x86-64 ELF and PE binaries. Dialects are pure `.sdev` files that translate deterministically to canonical v2.
3. An honest ask: "What would you want to see before trying it? I'm also looking for contributors. Here are good first issues: [link]."

Stay in the comments for the first 2–3 hours and reply to everyone.

### 4c. Call for contributors (pin it in GitHub Discussions)

**Help build sdev: no compiler experience needed**

sdev is a programming language you can write in your own spoken language. We'd love help with:
- 🌍 **Translations**: add or improve keywords for your language
- 📚 **Examples and lessons**: small programs for beginners
- 🔧 **Arduino examples**: real projects for the simulator
- 🧠 **Compiler work**: for those who want to go deep

Start here: [good first issues] · [CONTRIBUTING.md] · say hi in Discussions.

### 4d. Short video ideas (30 s each)
1. "I programmed in Bulgarian" — type `кажи`, hit run.
2. "Plain words → native Windows .exe" — write, compile, double-click.
3. "Arduino with no Arduino" — blink an LED in the simulator.
4. "This compiler compiles itself" — run the fixed-point check.

---

## 5. Next 30 days

- **Week 1:** LICENSE, CONTRIBUTING.md, good-first-issues, Discussions, README top section, `funding.json`, and GitHub Sponsors.
- **Week 2:** Email 20 teachers and clubs. Post on r/ProgrammingLanguages.
- **Week 3:** Run your first 1–2 classes and fix what confused students. Record 2 short videos.
- **Week 4:** Write and submit the NLnet proposal by **3 Jan 2027**, including your first usage numbers.

**Safety notes:** don't buy followers or stars, and never post the same link to many subreddits at once (it gets you shadow-banned). Personal emails to teachers beat mass mailing.
