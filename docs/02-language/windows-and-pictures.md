# Windows and Pictures in sdev v2

<!-- sdevbook: v2 — code cells on this page are sdev v2 even without a #!sdev v2 line -->

`lang/stdlib/v2/window.sdev` makes programs with windows of their own: buttons, fields, lists,
menus, dialogs, drawings. `picture.sdev` draws pictures and reads and writes PNG files.

## A window

```sdev norun
#!sdev v2
use "lang/stdlib/v2/window.sdev"

record Counter
  count is number or 0
end

to draw with ui: Ui, s: Counter
  ui.pad(24, 24).gap(12).column()
    ui.label(f"Clicked {s.count} times")
    if ui.button("Add one")
      set s.count += 1
    end
  ui.done()
end

run_window("Counter", 320, 160, Counter(), draw)
```

Save it as `counter.sdev` and start it with `sdev run counter.sdev`.

- `draw` draws the whole window, and is called again after everything the user does.
- A control answers at once: `ui.button(…)` is true when it was just pressed, and
  `set s.name to ui.field("Name", s.name, "")` gives the text as it is now.
- What the program knows is in a record of your own. `draw` may change its fields.
- `run_window` ends when the window is closed.

Larger examples: [`examples/windows`](../../examples/windows/), a to-do list and a gallery of
all controls.

## Where it works

| | |
|---|---|
| `sdev run` on Windows | yes; sdev starts a small helper through PowerShell, which is part of Windows |
| `sdev run` on Linux | yes, on X11 and, through XWayland, on Wayland |
| Native Linux programs, x86-64 and ARM64 | yes, without any library; a whole program is about 400 KB |
| macOS | only where an X server (XQuartz) runs; not tested |
| The Studio and other web pages | no windows; pictures and `pretend_window` work |

sdev draws every pixel itself, so a window looks the same everywhere.

## Boxes

| Call | Puts what follows |
|---|---|
| `ui.column()`, `ui.row()` | below each other, side by side |
| `ui.stack()` | on top of each other |
| `ui.scroll()` | below each other; scrolls when there is more than fits |
| `ui.card()` | into a column with a background and a border |
| `ui.grid(3)`, `ui.columns([200, 0, 0])` | into columns, all alike or as wide as said; 0 shares what is left |

Each needs `ui.done()`. If one is missing, the program says so.

`ui.space(10)` leaves room, `ui.push()` takes all that is left, `ui.divider()` draws a line.

## How things look

What you say before a thing holds for that thing:

```sdev norun
ui.width(200).bold().button("Save")
ui.pad(16, 12).gap(8).back(rgb(240, 240, 255)).round(10).row()
```

| | |
|---|---|
| Size | `width(n)`, `height(n)`, `fill()`, `fill_down()`, `share(2)`, `percent(50)`, `hug()`, `at_least(n)`, `at_most(n)` |
| Inside a box | `pad(x, y)`, `gap(n)`, `align(MIDDLE)` across, `spread(END_)` along; also `START`, `STRETCH`, `APART` |
| Colours | `back(c)`, `ink(c)`, `border(c)`, `hover(c)`, `dim()`, `seen(percent)` |
| Letters | `size(n)`, `bold()`, `mono()`, `lines(2)` |
| The rest | `round(n)`, `shadow()`, `disabled(yes)`, `appear(ms)`, `clip()` |

Sizes are points: a pixel on an ordinary screen, more on a fine one.

`ui.dark(true)` switches to dark colours. At first a window is as the desktop is, where sdev
can tell (on Windows). `ui.colour(ACCENT)` gives a colour of the theme, and
`ui.set_colour(ACCENT, rgb(200, 80, 40))` changes it. The names are `BACK`, `PANEL`, `TEXT_`,
`DIM`, `LINE_`, `ACCENT`, `ON_ACCENT`, `DANGER`, `FIELD_`, `HOVER`, `GOOD` and `WARN`.

## Controls

| Call | Gives |
|---|---|
| `button(label)`, `main_button`, `danger_button`, `quiet_button`, `link` | whether it was pressed |
| `switch(label, on)`, `check(label, on)` | on or off, as it is now |
| `choice(names, chosen)`, `segments(names, chosen)`, `tabs(names, chosen)` | which one, from 0 |
| `pick(label, names, chosen)` | the same, with a list that opens |
| `slider(label, value, low, high)` | the number |
| `field(label, value, hint)`, `secret(…)`, `editor(…)` | the text; `secret` shows dots, `editor` has many lines |
| `submitted()` | whether Enter was pressed in the field just before |
| `menu(label, names)`, `right_menu(names)` | the line that was taken, or -1; the second belongs to the thing before it and opens with the right button |
| `section(title, open)` | whether it is open; then draw what is in it |

To look at: `label`, `heading`, `badge`, `avatar(name)`, `icon(name)`, `image(picture, w, h)`,
`progress(part, of)`, `spinner()`, `skeleton(w, h)`.

The label of a field, slider or list is not drawn. It is its name for screen readers and
tests; put a `ui.label` before it if people should read it.

A box can be pressed as a whole: ask `ui.clicked()` between its start and its `done()`.

Things in a list that grows and shrinks need a name of their own, or the keyboard jumps to a
neighbour when one goes: `ui.key(task.name).row()`.

## On top of the rest

```sdev norun
if s.asking
  if ui.dialog("Delete everything?")
    set s.asking to false          # Escape, or a press beside it
  end
    if ui.danger_button("Delete")
      set s.asking to false
    end
  ui.done()
end
```

- A dialog is there as long as the program draws it. Nothing behind it can be used.
- `ui.drawer(title)` is the same at the right side.
- `if ui.popover("Options") … ui.done() end` is a button with a box of your own under it.
- `ui.tip("…")` explains the control before it when the pointer rests there.
- `ui.toast("…")`, `ui.good_toast`, `ui.bad_toast` show a note that goes by itself.

## Long lists

```sdev norun
for i in ui.list(length(s.names), 28)
  ui.list_row(i)
    ui.label(s.names[i])
  ui.done()
end
ui.list_done()
```

Only the lines that can be seen are drawn, so a million of them are as quick as ten. All are
equally high, here 28 points.

## Drawings

`ui.canvas(w, h)` gives an empty [picture](#pictures) at that place. It is drawn anew each time:

```sdev norun
set p to ui.canvas(200, 100)
p.circle(100, 50, 30, ui.colour(ACCENT))
```

## Keys, time, the clipboard

| | |
|---|---|
| `ui.pressed("ctrl+s")` | a shortcut; also `"f5"`, `"escape"`, `"delete"`, `"alt+left"`. Letters alone do not count while somebody writes in a field |
| `ui.focus()`, `ui.focused()` | gives the keyboard to the control before, asks whether it has it |
| `ui.every(1000)` | true once a second |
| `ui.start("saved")`, `ui.after("saved", 2000)` | true once, two seconds after the start (or after it was first asked) |
| `ui.glide("x", target, 200)` | a number on its way to `target`, for movement |
| `ui.motion(false)` | without movements |
| `ui.copy(text)` | into the clipboard |

Tab goes from control to control, Enter and the space bar press, arrows change sliders and
tabs. In fields the usual keys work: ctrl+a, c, x, v, z and y, ctrl+left, shift with arrows, a
double click for a word.

## The window itself

- `ui.title(text)`, `ui.fullscreen(true)`, `ui.close()`, `ui.quit()` (all windows).
- `if ui.closing() and s.unsaved` … `ui.stay()` keeps a window open that the user closes.
- `run_windows([window("A", 300, 200, a), window("B", 300, 200, b)])` shows several, and
  `open_window(window(…))` opens another one from `draw`.
- `ui.open_file()`, `ui.save_file()`, `ui.open_folder()` ask for a file. Its name comes later:
  `if ui.file() is Some path`. `ui.notify(title, text)` shows a note of the system. Both work
  on Windows only.

## Tests

`pretend_window` is a window nobody sees, with a clock that only moves when you say so:

```sdev
use "lang/stdlib/v2/window.sdev"

record Counter
  count is number or 0
end
to draw with ui: Ui, s: Counter
  if ui.button("Add one")
    set s.count += 1
  end
  ui.label(f"{s.count} times")
end

set s to Counter()
set t to pretend_window(320, 160, u => draw(u, s))
t.click("Add one")
t.press("enter")
say t.has("2 times")
say t.all_labels()
```

`click`, `right_click`, `point`, `type`, `press`, `wheel(x, y, 120)`, `press_at`, `move_to`,
`release_at`, `resize` and `wait_for(ms)` do things; `has`, `value`, `off`, `place`,
`focused_on` and `all_labels` ask. `t.picture().save("window.png")` shows what it looks like.
Every engine draws the same pixels, so a test may compare them.

## Pictures

```sdev
use "lang/stdlib/v2/picture.sdev"

set p to picture(200, 100, WHITE)
p.round_box(10, 10, 80, 40, 8, rgb(60, 120, 220))
p.circle(150, 50, 30, faded(rgb(220, 60, 60), 50))
p.path([20, 80, 60, 60, 100, 85.5], 4, BLACK)
p.write("Hello", 20, 18, 16, WHITE)
say p.pixel(50, 45)
say text_width("Hello", 16, PLAIN)
```

- Drawing: `box`, `round_box`, `frame`, `circle`, `ring`, `line`, `path` (through points),
  `shape` (what points go around), `write`, `write_in(BOLD, …)`, `put` and `put_part` for
  other pictures, `set_pixel`. `only(x, y, w, h)` limits it to a part until `everywhere()`.
- Colours: `rgb(r, g, b)`, `colour("#ff8800")`, `faded(c, 50)`, `between(a, b, 30)`.
- `p.save("a.png")`, `p.png()`, `load_picture("a.png")?`, `picture_of(bytes)?`, `p.scaled(w, h)`.
  Interlaced PNG files and other formats cannot be read.
- `clear_picture(w, h)` is empty: only what is drawn on it covers what it is put on.

There are plain, bold and equally wide letters (`PLAIN`, `BOLD`, `MONO`) for Latin, Greek and
Cyrillic, and signs such as ✓ → ★. They are outlines of the DejaVu fonts. Their licence is in
`src/lang-bridge/extended/letters.mjs` and must go along with programs that contain them,
which native programs do.

## Good to know

- A whole window is drawn natively in under a millisecond and takes about 7 under `sdev run`.
  A window in which nothing happens takes no time at all.
- Memory is never given back in sdev, but a window uses its own again. Long lists that `draw`
  builds anew each time do add up.
- On Windows screen readers find all controls, their values and what can be pressed. On Linux
  there is no such connection yet.
- Letters that take several keys (é from ´ and e, Chinese, Japanese) work on Windows, not yet
  on Linux. Text that runs from right to left is not supported.
- Windows belong to one task: draw and `run_window` in the same one. Work that takes long
  keeps a window waiting.
