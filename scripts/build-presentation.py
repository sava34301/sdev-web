"""Generate the Bulgarian PowerPoint presentation for SDEV (NET "John Atanasoff").

Reads the four embedded screenshots directly from ``sdev.docx`` in memory and
outputs ``SDEV_John_Atanasoff.pptx`` styled in SDEV's "Paper & Ink" palette.
"""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

# Slide geometry (16:9 widescreen)
SLIDE_W = 13.333
SLIDE_H = 7.5
MARGIN_X = 0.6
USABLE_W = SLIDE_W - 2 * MARGIN_X  # 12.133 in
TOTAL_SLIDES = 14

# "Paper & Ink" color tokens (from src/index.css)
PAPER = RGBColor(0xF7, 0xF5, 0xF0)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
BORDER_LIGHT = RGBColor(0xDC, 0xD8, 0xCE)
INK = RGBColor(0x13, 0x16, 0x1B)
INK_BG = RGBColor(0x0E, 0x10, 0x0F)
INK_CARD = RGBColor(0x17, 0x1B, 0x19)
BORDER_DARK = RGBColor(0x2B, 0x33, 0x2F)
MUTED_LIGHT = RGBColor(0x53, 0x5A, 0x64)
MUTED_DARK = RGBColor(0xA3, 0xAC, 0xA8)
EMERALD = RGBColor(0x0A, 0x70, 0x4E)
EMERALD_SOFT = RGBColor(0xE6, 0xF2, 0xEC)
EMERALD_DARK = RGBColor(0x25, 0xC4, 0x85)
LIME = RGBColor(0xD2, 0xFF, 0x29)
WARM_TINT = RGBColor(0xEF, 0xEC, 0xE3)

# Windows-safe Cyrillic fonts
FONT_HEADING = "Segoe UI Semibold"
FONT_BODY = "Segoe UI"
FONT_SERIF = "Georgia"
FONT_MONO = "Consolas"


@dataclass(frozen=True)
class Theme:
    bg: RGBColor
    card: RGBColor
    border: RGBColor
    fg: RGBColor
    muted: RGBColor
    emerald: RGBColor


LIGHT_THEME = Theme(PAPER, WHITE, BORDER_LIGHT, INK, MUTED_LIGHT, EMERALD)
DARK_THEME = Theme(INK_BG, INK_CARD, BORDER_DARK, RGBColor(0xF2, 0xF2, 0xEE), MUTED_DARK, EMERALD_DARK)


def load_docx_images(docx_path: Path) -> dict[str, tuple[bytes, int, int]]:
    """Extract word/media/image*.png bytes and pixel sizes from sdev.docx."""
    images: dict[str, tuple[bytes, int, int]] = {}
    with zipfile.ZipFile(docx_path, "r") as zf:
        for name in sorted(zf.namelist()):
            if name.startswith("word/media/") and name.lower().endswith(".png"):
                data = zf.read(name)
                with Image.open(io.BytesIO(data)) as im:
                    images[Path(name).name] = (data, im.width, im.height)
    return images


def set_bg(slide, color: RGBColor) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_rect(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    fill: RGBColor | None = None,
    line: RGBColor | None = None,
    line_pt: float = 1.0,
    rounded: bool = False,
):
    shape_type = MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE
    shp = slide.shapes.add_shape(shape_type, Inches(x), Inches(y), Inches(w), Inches(h))
    if rounded and len(shp.adjustments) > 0:
        shp.adjustments[0] = 0.04
    if fill is not None:
        shp.fill.solid()
        shp.fill.fore_color.rgb = fill
    else:
        shp.fill.background()
    if line is not None:
        shp.line.color.rgb = line
        shp.line.width = Pt(line_pt)
    else:
        shp.line.fill.background()
    return shp


def add_textbox(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    text: str = "",
    font: str = FONT_BODY,
    size: int = 14,
    color: RGBColor = INK,
    bold: bool = False,
    italic: bool = False,
    align: PP_ALIGN = PP_ALIGN.LEFT,
    valign: MSO_ANCHOR = MSO_ANCHOR.TOP,
    line_spacing: float = 1.15,
):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = valign
    tf.margin_left = Inches(0.04)
    tf.margin_right = Inches(0.04)
    tf.margin_top = Inches(0.02)
    tf.margin_bottom = Inches(0.02)
    if text:
        p = tf.paragraphs[0]
        p.alignment = align
        p.line_spacing = line_spacing
        r = p.add_run()
        r.text = text
        r.font.name = font
        r.font.size = Pt(size)
        r.font.color.rgb = color
        r.font.bold = bold
        r.font.italic = italic
    return tb


def add_rich_paragraphs(
    tf,
    items: Iterable[tuple[str, str]],
    body_color: RGBColor,
    title_color: RGBColor,
    size: int = 13,
    space_after: int = 7,
    bullet_prefix: str = "• ",
) -> None:
    """Populate a text_frame with bold lead-in + body text lines."""
    for idx, (lead, body) in enumerate(items):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.space_after = Pt(space_after)
        p.line_spacing = 1.15
        if lead:
            r1 = p.add_run()
            r1.text = f"{bullet_prefix}{lead} "
            r1.font.name = FONT_HEADING
            r1.font.size = Pt(size)
            r1.font.bold = True
            r1.font.color.rgb = title_color
            r2 = p.add_run()
            r2.text = body
            r2.font.name = FONT_BODY
            r2.font.size = Pt(size)
            r2.font.color.rgb = body_color
        else:
            r = p.add_run()
            r.text = f"{bullet_prefix}{body}"
            r.font.name = FONT_BODY
            r.font.size = Pt(size)
            r.font.color.rgb = body_color


def add_pill(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    text: str,
    fill: RGBColor,
    fg: RGBColor,
    font: str = FONT_MONO,
    size: int = 10,
    bold: bool = True,
    line: RGBColor | None = None,
):
    shp = add_rect(slide, x, y, w, h, fill=fill, line=line, rounded=True)
    if len(shp.adjustments) > 0:
        shp.adjustments[0] = 0.45
    tf = shp.text_frame
    tf.word_wrap = False
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.08)
    tf.margin_right = Inches(0.08)
    tf.margin_top = Inches(0.01)
    tf.margin_bottom = Inches(0.01)
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = text
    r.font.name = font
    r.font.size = Pt(size)
    r.font.color.rgb = fg
    r.font.bold = bold
    return shp


def add_chrome(
    slide,
    slide_num: int,
    section_eyebrow: str,
    title: str,
    subtitle: str = "",
    dark: bool = False,
) -> None:
    """Consistent header eyebrow, title, and footer for slides 2..13."""
    theme = DARK_THEME if dark else LIGHT_THEME
    set_bg(slide, theme.bg)

    # Top eyebrow + version badge
    add_textbox(
        slide, MARGIN_X, 0.34, 8.8, 0.28,
        text=section_eyebrow,
        font=FONT_MONO, size=10, color=theme.emerald, bold=True,
    )
    add_pill(
        slide, SLIDE_W - MARGIN_X - 1.55, 0.31, 1.55, 0.28,
        text="SDEV 5.1.0",
        fill=LIME if dark else INK_BG,
        fg=INK if dark else LIME,
        size=9,
    )

    # Thin divider under top bar
    add_rect(slide, MARGIN_X, 0.66, USABLE_W, 0.015, fill=theme.border)

    # Slide title + optional subtitle
    add_textbox(
        slide, MARGIN_X, 0.74, USABLE_W, 0.50,
        text=title,
        font=FONT_HEADING, size=25, color=theme.fg, bold=True,
    )
    if subtitle:
        add_textbox(
            slide, MARGIN_X, 1.23, USABLE_W, 0.30,
            text=subtitle,
            font=FONT_BODY, size=13, color=theme.muted,
        )

    # Bottom footer
    add_rect(slide, MARGIN_X, 7.00, USABLE_W, 0.012, fill=theme.border)
    add_textbox(
        slide, MARGIN_X, 7.06, 9.0, 0.28,
        text="SDEV — Език за програмиране  |  НЕТ „Джон Атанасов“  |  sdev.codes",
        font=FONT_MONO, size=9, color=theme.muted,
    )
    add_textbox(
        slide, SLIDE_W - MARGIN_X - 1.2, 7.06, 1.2, 0.28,
        text=f"{slide_num:02d} / {TOTAL_SLIDES:02d}",
        font=FONT_MONO, size=9, color=theme.muted, bold=True, align=PP_ALIGN.RIGHT,
    )


def add_notes(slide, notes_text: str) -> None:
    notes_slide = slide.notes_slide
    tf = notes_slide.notes_text_frame
    tf.text = notes_text


def add_card(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    body_items: Iterable[tuple[str, str]],
    dark: bool = False,
    accent_top: RGBColor | None = None,
    badge: str | None = None,
    title_size: int = 15,
    body_size: int = 12,
    bullet_prefix: str = "• ",
):
    theme = DARK_THEME if dark else LIGHT_THEME
    add_rect(slide, x, y, w, h, fill=theme.card, line=theme.border, line_pt=1.0, rounded=True)
    if accent_top is not None:
        add_rect(slide, x + 0.06, y, w - 0.12, 0.055, fill=accent_top)

    top_pad = 0.16 if accent_top else 0.14
    if badge:
        add_pill(
            slide, x + 0.18, y + top_pad, min(2.3, w - 0.36), 0.25,
            text=badge,
            fill=LIME if dark else EMERALD_SOFT,
            fg=INK if dark else EMERALD,
            size=9,
        )
        title_y = y + top_pad + 0.33
    else:
        title_y = y + top_pad

    add_textbox(
        slide, x + 0.18, title_y, w - 0.36, 0.36,
        text=title, font=FONT_HEADING, size=title_size, color=theme.fg, bold=True,
    )
    items_list = list(body_items)
    if items_list:
        body_y = title_y + 0.38
        body_h = max(0.3, (y + h) - body_y - 0.12)
        tb = add_textbox(slide, x + 0.18, body_y, w - 0.36, body_h)
        add_rich_paragraphs(
            tb.text_frame,
            items_list,
            body_color=theme.muted,
            title_color=theme.fg,
            size=body_size,
            space_after=6,
            bullet_prefix=bullet_prefix,
        )


def add_code_card(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    badge: str,
    code: str,
    code_color: RGBColor,
    accent_top: RGBColor,
) -> None:
    """Dark Ink card with badge, title, and monospace code block without overlaps."""
    add_card(
        slide, x, y, w, h,
        title=title, badge=badge, dark=True, accent_top=accent_top,
        body_items=[], title_size=13,
    )
    code_y = y + 0.16 + 0.33 + 0.34
    code_h = max(0.35, (y + h) - code_y - 0.10)
    add_textbox(
        slide, x + 0.18, code_y, w - 0.36, code_h,
        text=code, font=FONT_MONO, size=12, color=code_color,
    )


def add_framed_screenshot(
    slide,
    img_info: tuple[bytes, int, int],
    x: float,
    y: float,
    max_w: float,
    max_h: float,
    caption: str,
) -> None:
    """Place a screenshot inside a crisp Paper card preserving exact aspect ratio."""
    data, px_w, px_h = img_info
    pad = 0.10
    cap_h = 0.34
    avail_w = max_w - 2 * pad
    avail_h = max_h - 2 * pad - cap_h
    ratio = px_w / px_h

    if avail_w / avail_h > ratio:
        img_h = avail_h
        img_w = img_h * ratio
    else:
        img_w = avail_w
        img_h = img_w / ratio

    box_w = img_w + 2 * pad
    box_h = img_h + 2 * pad + cap_h
    box_x = x + (max_w - box_w) / 2
    box_y = y + (max_h - box_h) / 2

    add_rect(slide, box_x, box_y, box_w, box_h, fill=WHITE, line=BORDER_LIGHT, line_pt=1.2, rounded=True)
    slide.shapes.add_picture(
        io.BytesIO(data),
        Inches(box_x + pad),
        Inches(box_y + pad),
        width=Inches(img_w),
        height=Inches(img_h),
    )
    add_textbox(
        slide, box_x + pad, box_y + pad + img_h + 0.04, img_w, 0.28,
        text=caption, font=FONT_MONO, size=9, color=MUTED_LIGHT, align=PP_ALIGN.CENTER,
    )


def build_presentation(docx_path: Path, out_path: Path) -> None:
    images = load_docx_images(docx_path)
    required = ["image1.png", "image2.png", "image3.png", "image4.png"]
    for name in required:
        if name not in images:
            raise FileNotFoundError(f"Missing {name} inside {docx_path}")

    prs = Presentation()
    prs.slide_width = Inches(SLIDE_W)
    prs.slide_height = Inches(SLIDE_H)
    blank = prs.slide_layouts[6]

    # ── SLIDE 1: Cover ────────────────────────────────────────────────────────
    s1 = prs.slides.add_slide(blank)
    set_bg(s1, PAPER)
    add_rect(s1, 0, 0, SLIDE_W, 0.08, fill=EMERALD)

    add_pill(
        s1, MARGIN_X, 0.50, 6.2, 0.34,
        text="НАЦИОНАЛЕН ЕСЕНЕН ТУРНИР „ДЖОН АТАНАСОВ“  •  SDEV 5.1.0",
        fill=INK_BG, fg=LIME, size=10,
    )

    add_textbox(
        s1, MARGIN_X, 0.98, 7.2, 0.96,
        text="SDEV", font=FONT_HEADING, size=62, color=INK, bold=True,
    )
    add_textbox(
        s1, MARGIN_X, 2.02, 7.2, 0.55,
        text="Един език за програмиране. Всеки стил.",
        font=FONT_HEADING, size=26, color=INK, bold=True,
    )
    # Lime highlight underline + editorial italic tagline
    add_rect(s1, MARGIN_X, 2.74, 4.85, 0.36, fill=LIME)
    add_textbox(
        s1, MARGIN_X + 0.06, 2.66, 6.8, 0.52,
        text="Пиши код така, както говориш.",
        font=FONT_SERIF, size=24, color=INK, italic=True,
    )

    add_textbox(
        s1, MARGIN_X, 3.30, 7.1, 0.90,
        text=(
            "Уеб приложения, 2D графика, карти, машинно обучение, "
            "30 вида микроконтролери и самохостващ се компилатор до "
            "WebAssembly и самостоятелни програми за Linux и Windows."
        ),
        font=FONT_BODY, size=14, color=MUTED_LIGHT,
    )

    # Author & Advisor card (exact info from Приложение 1)
    add_rect(s1, MARGIN_X, 4.55, 7.15, 2.25, fill=WHITE, line=BORDER_LIGHT, rounded=True)
    add_rect(s1, MARGIN_X, 4.55, 0.08, 2.25, fill=EMERALD)
    tb_auth = add_textbox(s1, MARGIN_X + 0.25, 4.70, 6.75, 1.95)
    add_rich_paragraphs(
        tb_auth.text_frame,
        [
            ("Автор:", "Сава Бойков Миланов, VII а клас"),
            ("Училище:", "ПМГ „Христо Смирненски“, гр. Перник"),
            ("Ръководител:", "Кристияна Валериева Георгиева, учител по информатика и ИТ"),
            ("Онлайн платформа:", "https://sdev.codes   •   Версия: 5.1.0"),
        ],
        body_color=MUTED_LIGHT, title_color=INK, size=13, space_after=8, bullet_prefix="",
    )

    # Right KPI column (matching Фиг. 1 stats)
    kpis = [
        ("2", "Изпълними среди", "WebAssembly в браузъра + Native x86-64"),
        ("26", "Говорими езика", "Вкл. български ключови думи и лични диалекти"),
        ("88", "Самокомпилации", "Автоматични теста до побайтово идентичен резултат"),
        ("0", "Външни зависимости", "Самостоятелни .exe и Linux програми без C/C++"),
    ]
    for i, (val, lbl, desc) in enumerate(kpis):
        ky = 1.05 + i * 1.45
        add_rect(s1, 8.20, ky, 4.53, 1.26, fill=WHITE, line=BORDER_LIGHT, rounded=True)
        add_textbox(
            s1, 8.38, ky + 0.10, 1.25, 0.95,
            text=val, font=FONT_HEADING, size=38, color=EMERALD, bold=True,
            valign=MSO_ANCHOR.MIDDLE,
        )
        add_textbox(
            s1, 9.68, ky + 0.20, 2.90, 0.34,
            text=lbl, font=FONT_HEADING, size=14, color=INK, bold=True,
        )
        add_textbox(
            s1, 9.68, ky + 0.56, 2.90, 0.56,
            text=desc, font=FONT_BODY, size=11, color=MUTED_LIGHT,
        )

    add_notes(
        s1,
        "Здравейте, жури и гости! Казвам се Сава Миланов от 7.а клас в ПМГ „Христо Смирненски“, Перник, "
        "с научен ръководител г-жа Кристияна Георгиева. Представям проекта SDEV — единен език за програмиране "
        "и среда за разработка, публикуван на https://sdev.codes (версия 5.1.0). Целта му е един език да позволява "
        "какво ли не — от достъпно начало на български до самохостващ се компилатор за нативни програми.",
    )

    # ── SLIDE 2: Проблемът и визията ──────────────────────────────────────────
    s2 = prs.slides.add_slide(blank)
    add_chrome(
        s2, 2, "01 / ПРОБЛЕМ И ВИЗИЯ",
        "Защо създадохме SDEV?",
        "Преодоляване на фрагментацията между образованието и реалната разработка",
    )

    add_card(
        s2, MARGIN_X, 1.72, 5.90, 3.25,
        title="Проблемът днес",
        badge="АНАЛИЗ НА ПОТРЕБНОСТИТЕ",
        accent_top=BORDER_LIGHT,
        body_items=[
            ("Уеб разработка:", "изисква HTML, CSS, JavaScript и TypeScript едновременно."),
            ("Микроконтролери:", "изискват преминаване към сложен C++ синтаксис."),
            ("Игри, данни, десктоп:", "всяка област налага нов език и нова среда."),
            ("Бърз таван при блоково кодиране:", "среди като Scratch помагат в началото, но не позволяват плавен преход към реални проекти."),
        ],
        title_size=17, body_size=13,
    )

    add_card(
        s2, MARGIN_X + 6.23, 1.72, 5.90, 3.25,
        title="Решението SDEV",
        badge="УНИФИЦИРАН ПОДХОД",
        dark=True,
        accent_top=LIME,
        body_items=[
            ("Един общ език и една среда:", "за сайтове, приложения, 2D графика, карти, машинно обучение и хардуер."),
            ("Без множество синтаксиси:", "при желание — и без фиксиран синтаксис чрез локален ИИ слой."),
            ("Две вградени версии:", "V1 „Classical“ и V2 „Prism“ с обща стандартна библиотека."),
            ("Път без таван:", "същият код стига от първия ред в браузъра до самостоятелен .exe файл."),
        ],
        title_size=17, body_size=13,
    )

    pillars = [
        ("SDEV for Everyone", "26 говорими езика (вкл. български), лични диалекти и безплатен ИИ слой в браузъра."),
        ("Един език за всичко", "Уеб, прозорци, 2D графика, карти, класна стая в реално време и 30 микроконтролера."),
        ("Инженерна мощ под капака", "Самохостващ се компилатор на самия SDEV до WebAssembly, Linux и Windows (.exe)."),
    ]
    pw = (USABLE_W - 0.44) / 3
    for i, (ptitle, pbody) in enumerate(pillars):
        px = MARGIN_X + i * (pw + 0.22)
        add_card(
            s2, px, 5.18, pw, 1.62,
            title=ptitle,
            body_items=[("", pbody)],
            accent_top=EMERALD,
            title_size=14, body_size=12, bullet_prefix="",
        )

    add_notes(
        s2,
        "Днес учениците и начинаещите се сблъскват с огромна преграда: за уеб трябват HTML, CSS и JavaScript, "
        "за микроконтролери — C++, а за игри или наука за данни — още езици. Блоковите среди като Scratch са чудесни "
        "за старт, но бързо удрят таван. SDEV обединява всичко в един език, като същевременно пази лекотата за "
        "начинаещи и осигурява истински компилатор под капака.",
    )

    # ── SLIDE 3: Платформата и двете лица (Фиг. 1) ────────────────────────────
    s3 = prs.slides.add_slide(blank)
    add_chrome(
        s3, 3, "02 / ПЛАТФОРМАТА SDEV.CODES",
        "Две лица в една платформа",
        "Достъпно начало за ученици и пълна архитектурна дълбочина за инженери",
    )

    add_framed_screenshot(
        s3, images["image1.png"], MARGIN_X, 1.68, 7.35, 5.12,
        "Фиг. 1. Начална страница („Paper & Ink“) — https://sdev.codes",
    )

    right_cards_s3 = [
        ("SDEV for Everyone", "Ясно начало без сложни системни термини — идеално за обучение и бърз старт в час."),
        ("SDEV Under the Hood", "Отделен изглед с технически детайли за компилатора, VM, байткода и архитектурата."),
        ("Две ревизии: V1 и V2", "V1 „Classical“ за класически стил и V2 „Prism“ за модерен изразителен синтаксис."),
        ("Многоезичност и теми", "Интерфейс на 5 езика (BG, EN, ES, FR, DE) + Light/Dark режим, достъпен директно в браузъра."),
    ]
    for i, (ct, cb) in enumerate(right_cards_s3):
        cy = 1.68 + i * 1.30
        add_card(
            s3, MARGIN_X + 7.58, cy, 4.55, 1.18,
            title=ct,
            body_items=[("", cb)],
            accent_top=LIME if i == 0 else EMERALD,
            title_size=14, body_size=11, bullet_prefix="",
        )

    add_notes(
        s3,
        "На началната страница на sdev.codes сме разделили ясно двата свята: „SDEV for Everyone“ за достъпно начало "
        "и „SDEV Under the Hood“ за инженери. Платформата поддържа две версии на езика — Classical и Prism, "
        "има интерфейс на 5 езика и светла/тъмна тема, и работи веднага в браузъра без инсталация.",
    )

    # ── SLIDE 4: 26 говорими езика и Dialect Studio (Фиг. 3) ──────────────────
    s4 = prs.slides.add_slide(blank)
    add_chrome(
        s4, 4, "03 / ГОВОРИМИ ЕЗИЦИ И ДИАЛЕКТИ",
        "26 говорими езика и Dialect Studio",
        "Вграден български синтаксис, персонализирани диалекти и превод без участие на ИИ",
    )

    # Left column: two code comparisons + callout
    add_code_card(
        s4, MARGIN_X, 1.68, 5.55, 1.50,
        title="Стандартен SDEV (English)",
        badge="V2 „PRISM“",
        code='forge greeting be "Здравей, турнир!"\nspeak(greeting)',
        code_color=LIME,
        accent_top=EMERALD_DARK,
    )

    add_code_card(
        s4, MARGIN_X, 3.32, 5.55, 1.54,
        title="На български език („Сдев“)",
        badge="БЪЛГАРСКИ КЛЮЧОВИ ДУМИ",
        code='изкова поздрав бъде "Здравей, турнир!"\nкажи(поздрав)   // цикъл, обмисли, върни',
        code_color=RGBColor(0xF2, 0xF2, 0xEE),
        accent_top=LIME,
    )

    add_card(
        s4, MARGIN_X, 5.02, 5.55, 1.78,
        title="Лични и модулни диалекти",
        accent_top=EMERALD,
        body_items=[
            ("Чисти .sdev правила:", "превеждат се детерминистично към каноничен v2 без ИИ."),
            ("Модулни диалекти:", "превключване на функции, разширения и библиотеки."),
            ("Диалектни адаптери:", "бутон „Преведи“ за превръщане на код между различни диалекти и в класната стая."),
        ],
        title_size=14, body_size=11,
    )

    add_framed_screenshot(
        s4, images["image3.png"], MARGIN_X + 5.78, 1.68, 6.35, 5.12,
        "Фиг. 3. Dialect Studio и вградена таблица с български ключови думи",
    )

    add_notes(
        s4,
        "Една от най-отличителните черти на SDEV е поддръжката на 26 говорими езика — включително български "
        "с ключови думи като изкова, бъде, кажи, цикъл, обмисли и върни. Чрез Dialect Studio всеки може да си "
        "направи собствен синтаксис като чист .sdev файл, който се превежда по точни правила без ИИ, а с бутона "
        "„Преведи“ учениците в класната стая могат да превръщат кода между различни диалекти.",
    )

    # ── SLIDE 5: Кодов анализатор с локален ИИ ────────────────────────────────
    s5 = prs.slides.add_slide(blank)
    add_chrome(
        s5, 5, "04 / КОДОВ АНАЛИЗАТОР И БЕЗОПАСНОСТ",
        "Синтаксис по желание — с локален ИИ в браузъра",
        "Превръща свободно написан текст (!#ai) в работещ SDEV, без да пипа валидния код",
    )

    # Top 3-step pipeline
    steps = [
        ("1. Свободен стил (!#ai)", "Потребителят пише на естествен език или неформален псевдокод.", WHITE, INK, BORDER_LIGHT),
        ("2. Локален ИИ слой", "Работи безплатно в браузъра чрез WebGPU (WebLLM); опционално локален сървър или облак.", INK_BG, RGBColor(0xF2, 0xF2, 0xEE), EMERALD_DARK),
        ("3. Каноничен SDEV код", "Превежда се до чист SDEV (ai-dialect.sdev) и се изпълнява от същата VM / компилатор.", EMERALD_SOFT, INK, EMERALD),
    ]
    sw = 3.65
    gap = 0.59
    for i, (st, sb, sfill, sfg, sline) in enumerate(steps):
        sx = MARGIN_X + i * (sw + gap)
        add_rect(s5, sx, 1.78, sw, 1.85, fill=sfill, line=sline, line_pt=1.5, rounded=True)
        add_textbox(
            s5, sx + 0.20, 1.94, sw - 0.40, 0.36,
            text=st, font=FONT_HEADING, size=15, color=sfg, bold=True,
        )
        add_textbox(
            s5, sx + 0.20, 2.38, sw - 0.40, 1.05,
            text=sb, font=FONT_BODY, size=12,
            color=MUTED_DARK if sfill == INK_BG else MUTED_LIGHT,
        )
        if i < 2:
            add_textbox(
                s5, sx + sw + 0.05, 2.40, gap - 0.10, 0.55,
                text="→", font=FONT_HEADING, size=26, color=EMERALD, bold=True, align=PP_ALIGN.CENTER,
            )

    # Bottom 3 protection guarantee cards
    guarantees = [
        (
            "Защита на авторския код",
            "ЗАЩИТА #1",
            [("Никога не презаписва валиден код:", "ако програмата се компилира и всички имена са дефинирани, тя достига до компилатора побайтово непроменена.")],
        ),
        (
            "Изолация за хардуер",
            "ЗАЩИТА #2",
            [("Блокове за платки (board):", "обработват се отделно от специализиран хардуерен четец и никога не се пренаписват като SDEV.")],
        ),
        (
            "Детерминистични диалекти",
            "ЗАЩИТА #3",
            [("Предвидимост без ИИ:", "личните диалекти се превеждат по точни синтактични правила и никога не минават през ИИ модела.")],
        ),
    ]
    gw = (USABLE_W - 0.44) / 3
    for i, (gt, gbadge, gitems) in enumerate(guarantees):
        gx = MARGIN_X + i * (gw + 0.22)
        add_card(
            s5, gx, 3.95, gw, 2.80,
            title=gt, badge=gbadge, body_items=gitems,
            accent_top=LIME if i == 0 else EMERALD,
            title_size=15, body_size=12, bullet_prefix="",
        )

    add_notes(
        s5,
        "Кодовият анализатор е безсинтаксисната версия на SDEV. Когато файлът започва с !#ai, локален ИИ модел "
        "в браузъра чрез WebGPU и WebLLM превръща свободния текст в каноничен SDEV — напълно безплатно и без "
        "инсталация. Ключово инженерен принцип е защитата: валиден авторски код никога не се пипа, хардуерните "
        "board блокове се обработват отделно, а личните диалекти се превеждат строго детерминистично без ИИ.",
    )

    # ── SLIDE 6: Уеб среда за разработка (Фиг. 2) ─────────────────────────────
    s6 = prs.slides.add_slide(blank)
    add_chrome(
        s6, 6, "05 / СРЕДА ЗА РАЗРАБОТКА (IDE) И ИНСТРУМЕНТИ",
        "Пълноценна IDE в браузъра, на десктоп и в терминала",
        "Бързо зареждане, проверка на грешки в реално време и 881 вградени функции",
    )

    add_framed_screenshot(
        s6, images["image2.png"], MARGIN_X, 1.68, 7.35, 5.12,
        "Фиг. 2. Уеб среда за разработка (IDE) с редактор, изследовател на файлове и REPL",
    )

    ide_features = [
        ("Time-Travel дебъгер", "Връщане стъпка по стъпка назад във времето за лесно проследяване на грешки."),
        ("Live Scratchpad и тетрадки", "Моментални експерименти и интерактивни тетрадки за код."),
        ("Live Classroom", "Съвместна работа в час в реално време между учител и ученици."),
        ("Справочник за 881 функции", "Редактор (CodeMirror 6) с проверка на грешки и отложено зареждане на тежките панели."),
        ("4 среди за работа", "Уеб IDE, самостоятелно Desktop приложение (Electron), CLI и VS Code разширение + MCP."),
    ]
    for i, (ft, fb) in enumerate(ide_features):
        fy = 1.68 + i * 1.04
        add_card(
            s6, MARGIN_X + 7.58, fy, 4.55, 0.94,
            title=ft, body_items=[("", fb)],
            accent_top=EMERALD if i % 2 == 0 else LIME,
            title_size=13, body_size=10, bullet_prefix="",
        )

    add_notes(
        s6,
        "На фигура 2 виждате уеб средата за разработка, изградена с React и CodeMirror 6. Тя предлага Time-Travel "
        "дебъгер за връщане назад във времето, Live Scratchpad, тетрадки за код, виртуална класна стая в реално "
        "време и справочник за 881 функции. Освен в браузъра, SDEV се предлага като Electron десктоп приложение, "
        "CLI инструмент и разширение за VS Code.",
    )

    # ── SLIDE 7: Архитектура (4 модула) ───────────────────────────────────────
    s7 = prs.slides.add_slide(blank)
    add_chrome(
        s7, 7, "06 / ЛОГИЧЕСКА АРХИТЕКТУРА",
        "Четири взаимосвързани модула",
        "Модулна структура от езиковото ядро до приложните области",
    )

    modules = [
        (
            "МОДУЛ 1  •  lang/, bin/",
            "Езиково ядро и компилатори",
            [
                ("Чисто SDEV ядро:", "около 650 файла, написани на самия език."),
                ("Компилатори за v2 и v1:", "поддръжка на класически и модерен синтаксис."),
                ("Изпълнение навсякъде:", "WebAssembly в браузъра, конзолна машина sdev-vm и директни Linux, Windows (.exe) и WASI 0.2 файлове."),
            ],
            EMERALD, False,
        ),
        (
            "МОДУЛ 2  •  src/lang/dialect/, lang/agent/",
            "Лични диалекти и Кодов анализатор",
            [
                ("Dialect Studio:", "смяна на ключови думи и стил (вкл. българския „Сдев“)."),
                ("Споделяне и адаптери:", "превод между диалекти и в класната стая."),
                ("Локален ИИ слой:", "превръща свободен текст в работещ код директно в езика (браузър, локален сървър или облак)."),
            ],
            LIME, False,
        ),
        (
            "МОДУЛ 3  •  Web, Electron, CLI, VS Code",
            "Среда за разработка и инструменти",
            [
                ("Уеб и настолно IDE:", "проверка на грешки, Time-Travel дебъгер, тетрадки."),
                ("Live Classroom:", "синхронизация в реално време без конфликти."),
                ("Разширяемост:", "CLI, VS Code разширение, MCP, /extensions и /libraries."),
            ],
            EMERALD, False,
        ),
        (
            "МОДУЛ 4  •  Web, Graphics, Hardware, ML, OCE",
            "Приложни домейни и OCE",
            [
                ("Визуални и уеб средства:", "сайтове, прозорци, 2D графика и интерактивни карти."),
                ("Хардуер:", "30 микроконтролера (10 232 библ.), симулатор и USB качване."),
                ("Интелигентност:", "GPU невронни мрежи и Онтологичният каузален двигател OCE (64 KB)."),
            ],
            LIME, True,
        ),
    ]
    mw = (USABLE_W - 0.30) / 2
    mh = 2.48
    for i, (mbadge, mtitle, mitems, macc, mdark) in enumerate(modules):
        col = i % 2
        row = i // 2
        mx = MARGIN_X + col * (mw + 0.30)
        my = 1.72 + row * (mh + 0.24)
        add_card(
            s7, mx, my, mw, mh,
            title=mtitle, badge=mbadge, body_items=mitems,
            dark=mdark, accent_top=macc, title_size=15, body_size=12,
        )

    add_notes(
        s7,
        "Цялата система е организирана в четири ясно разделени модула: първо, езиковото ядро и компилаторите "
        "в lang/ и bin/; второ, модулът за диалекти и кодовия анализатор; трето, инструментите за разработка — "
        "уеб IDE, десктоп приложение, CLI и VS Code; и четвърто, приложните домейни за уеб, графика, карти, "
        "хардуер, машинно обучение и каузалния двигател OCE.",
    )

    # ── SLIDE 8: Самохостващ се компилатор (DARK SLIDE) ───────────────────────
    s8 = prs.slides.add_slide(blank)
    add_chrome(
        s8, 8, "07 / SDEV UNDER THE HOOD",
        "Самохостващ се компилатор и нативна генерация",
        "Компилатор, написан на самия SDEV, който компилира сам себе си до побайтова идентичност",
        dark=True,
    )

    # Bootstrap flow diagram
    boot_steps = [
        ("Изходен код на компилатора", "~650 файла на SDEV", INK_CARD, BORDER_DARK),
        ("Етап 1: Компилация", "Генерира компилатор (Stage 1)", INK_CARD, EMERALD_DARK),
        ("Етап 2: Самокомпилация", "Stage 1 компилира сам себе си", INK_CARD, EMERALD_DARK),
        ("Побайтово идентичен", "100% съвпадение + 88 теста", LIME, LIME),
    ]
    bw = 2.66
    bgap = 0.49
    for i, (bt, bs, bfill, bline) in enumerate(boot_steps):
        bx = MARGIN_X + i * (bw + bgap)
        is_final = i == 3
        add_rect(s8, bx, 1.80, bw, 1.48, fill=bfill, line=bline, line_pt=1.5, rounded=True)
        add_textbox(
            s8, bx + 0.14, 1.98, bw - 0.28, 0.45,
            text=bt, font=FONT_HEADING, size=14, color=INK if is_final else RGBColor(0xF2, 0xF2, 0xEE), bold=True,
            align=PP_ALIGN.CENTER,
        )
        add_textbox(
            s8, bx + 0.14, 2.52, bw - 0.28, 0.56,
            text=bs, font=FONT_BODY, size=12, color=INK if is_final else MUTED_DARK,
            align=PP_ALIGN.CENTER,
        )
        if i < 3:
            add_textbox(
                s8, bx + bw + 0.04, 2.25, bgap - 0.08, 0.50,
                text="→", font=FONT_HEADING, size=24, color=LIME, bold=True, align=PP_ALIGN.CENTER,
            )

    # 4 metric cards below
    eng_cards = [
        ("1 024+ файла", "Мащаб на проекта", "Над 1 024 файла общо, от които ~650 са написани изцяло на самия SDEV."),
        ("88 теста", "Верификация на компилатора", "Автоматизиран пакет от 88 проверки за двуетапно самокомпилиране."),
        ("209 функции", "Еднакво поведение", "Автоматичен агент проверява 209 езикови функции между браузър, VM и нативен код."),
        ("0 зависимости", "Linux, Windows .exe, WASI", "Директно създаване на изпълними файлове без нужда от инсталиран C/C++ компилатор."),
    ]
    ew = (USABLE_W - 0.60) / 4
    for i, (ev, et, eb) in enumerate(eng_cards):
        ex = MARGIN_X + i * (ew + 0.20)
        add_rect(s8, ex, 3.65, ew, 3.05, fill=INK_CARD, line=BORDER_DARK, rounded=True)
        add_rect(s8, ex + 0.06, 3.65, ew - 0.12, 0.055, fill=LIME if i % 2 == 0 else EMERALD_DARK)
        add_textbox(
            s8, ex + 0.18, 3.85, ew - 0.36, 0.65,
            text=ev, font=FONT_HEADING, size=26, color=LIME if i % 2 == 0 else EMERALD_DARK, bold=True,
        )
        add_textbox(
            s8, ex + 0.18, 4.55, ew - 0.36, 0.42,
            text=et, font=FONT_HEADING, size=14, color=RGBColor(0xF2, 0xF2, 0xEE), bold=True,
        )
        add_textbox(
            s8, ex + 0.18, 5.02, ew - 0.36, 1.48,
            text=eb, font=FONT_BODY, size=12, color=MUTED_DARK,
        )

    add_notes(
        s8,
        "Под капака SDEV притежава напълно самохостващ се компилатор: написан е на самия SDEV и се компилира "
        "в два етапа, докато даде побайтово напълно идентичен резултат — доказано с 88 автоматични теста. "
        "Освен това генерира самостоятелни програми за Linux, Windows (.exe) и WASI 0.2 без външни C/C++ "
        "инструменти, а автоматичен агент следи 209 езикови възможности да работят еднакво навсякъде.",
    )

    # ── SLIDE 9: Уеб, графика, карти и 30 микроконтролера ─────────────────────
    s9 = prs.slides.add_slide(blank)
    add_chrome(
        s9, 9, "08 / ЕДИН ЕЗИК ЗА ВСИЧКО",
        "Уеб, 2D графика, карти и 30 микроконтролера",
        "От браузърни интерфейси до реални хардуерни платки без смяна на езика",
    )

    domains = [
        (
            "УЕБ И ДЕСКТОП",
            "Уеб страници и прозорци",
            [
                ("Директно в SDEV:", "създаване на модерни уеб страници и прозоречни приложения."),
                ("Без HTML/CSS/JS бариери:", "еднаква логика и общи типове данни."),
            ],
            EMERALD,
        ),
        (
            "ВИЗУАЛИЗАЦИЯ",
            "2D графика и интерактивни карти",
            [
                ("2D Canvas:", "анимации, игри и физични симулации с мигновен преглед."),
                ("Интерактивни карти:", "вградена поддръжка за картографски проекти и данни."),
            ],
            LIME,
        ),
        (
            "ХАРДУЕРНА ПЛАТФОРМА",
            "30 вида микроконтролери",
            [
                ("Поддържани платки:", "Arduino, ESP32, Raspberry Pi Pico и още 27 модела."),
                ("Огромен каталог:", "вграден индекс от 10 232 хардуерни библиотеки."),
            ],
            LIME,
        ),
        (
            "БРАУЗЪР → ПЛАТКА",
            "Симулация и директно USB качване",
            [
                ("Хардуерен симулатор:", "тестване на схеми и код без физическа платка."),
                ("Web Serial / WebUSB:", "качване на фърмуер директно от браузъра по USB."),
            ],
            EMERALD,
        ),
    ]
    dw = (USABLE_W - 0.30) / 2
    dh = 2.48
    for i, (dbadge, dtitle, ditems, dacc) in enumerate(domains):
        col = i % 2
        row = i // 2
        dx = MARGIN_X + col * (dw + 0.30)
        dy = 1.72 + row * (dh + 0.24)
        add_card(
            s9, dx, dy, dw, dh,
            title=dtitle, badge=dbadge, body_items=ditems,
            accent_top=dacc, title_size=16, body_size=12,
        )

    add_notes(
        s9,
        "На практика това означава, че един и същи език покрива уеб страници, прозорци, 2D графика и интерактивни "
        "карти, но също така и вграден софтуер за 30 модела микроконтролери — включително Arduino, ESP32 и Pico — "
        "с каталог от 10 232 библиотеки, вграден симулатор и директно качване през браузъра по Web Serial и WebUSB.",
    )

    # ── SLIDE 10: Машинно обучение и OCE ──────────────────────────────────────
    s10 = prs.slides.add_slide(blank)
    add_chrome(
        s10, 10, "09 / МАШИННО ОБУЧЕНИЕ И КАУЗАЛНО ОТКРИВАНЕ",
        "Невронни мрежи с GPU и Онтологичен каузален двигател (OCE)",
        "Компактен 64 KB модул на самия SDEV, който сам извежда физични закони без предварително обучение",
    )

    # Top two overview cards
    add_card(
        s10, MARGIN_X, 1.72, 5.90, 2.00,
        title="Библиотека за невронни мрежи",
        badge="GPU УСКОРЕНИЕ",
        accent_top=EMERALD,
        body_items=[
            ("Автоматично диференциране:", "вградено в езика за обучение на невронни мрежи."),
            ("WebGPU ускорение:", "висока производителност директно в браузъра."),
        ],
        title_size=16, body_size=12,
    )

    add_card(
        s10, MARGIN_X + 6.23, 1.72, 5.90, 2.00,
        title="Онтологичен каузален двигател (OCE)",
        badge="64 KB  •  БЕЗ ПРЕДВАРИТЕЛНО ОБУЧЕНИЕ",
        dark=True, accent_top=LIME,
        body_items=[
            ("Написан на самия SDEV:", "компактен 64 KB модул с идентичен резултат в JS, Python и нативно."),
            ("Безтегловно откриване:", "открива причинно-следствени закони от наблюдения в реално време."),
        ],
        title_size=16, body_size=12,
    )

    # Bottom 2 live demo cards
    add_card(
        s10, MARGIN_X, 3.96, 5.90, 2.82,
        title="Живо демо 1: Виртуален Arduino температурен сензор",
        badge="ПРИМЕР НА SDEV.CODES",
        accent_top=LIME,
        body_items=[
            ("Наблюдение:", "OCE чете потока от стойности на виртуалния сензор за температура."),
            ("Резултат:", "двигателят сам открива математическия тренд и предсказва следващата температура в реално време — без предварително обучен модел."),
        ],
        title_size=15, body_size=12,
    )

    add_card(
        s10, MARGIN_X + 6.23, 3.96, 5.90, 2.82,
        title="Живо демо 2: 2D Canvas топка и гравитация в 60 байта",
        badge="ПРИМЕР НА SDEV.CODES",
        accent_top=EMERALD,
        body_items=[
            ("Наблюдение:", "OCE наблюдава координатите и скоростта на падаща топка в 2D Canvas."),
            ("Резултат:", "сам извежда закона за гравитацията и го представя компактно едва в 60 байта."),
        ],
        title_size=15, body_size=12,
    )

    add_notes(
        s10,
        "Освен стандартно машинно обучение с автоматично диференциране и WebGPU ускорение, SDEV включва "
        "Онтологичния каузален двигател OCE — модул от едва 64 килобайта, написан на самия SDEV. Без предварително "
        "обучение той открива закономерности директно от данни. На сайта има две живи демонстрации: температурен "
        "сензор на виртуален Arduino, където OCE предсказва следващата температура, и 2D топка, при която сам "
        "извежда закона за гравитацията в 60 байта.",
    )

    # ── SLIDE 11: Етапи на реализация и технологичен стек ─────────────────────
    s11 = prs.slides.add_slide(blank)
    add_chrome(
        s11, 11, "10 / РЕАЛИЗАЦИЯ И ТЕХНОЛОГИИ",
        "Основни етапи и технологичен стек",
        "Систематично изграждане от проектиране на синтаксиса до пълна екосистема",
    )

    # Left: 6 timeline milestones
    milestones = [
        ("1", "Проучване и проектиране", "Визия, ревизии V1 „Classical“ и V2 „Prism“, поддръжка за 26 говорими езика."),
        ("2", "Ядро и самохостващ компилатор", "~650 SDEV файла, WASM, sdev-vm, двуетапна самокомпилация и Linux / Windows .exe."),
        ("3", "IDE и инструменти", "Платформата sdev.codes, Time-Travel дебъгер, Live Classroom, Desktop, CLI, VS Code."),
        ("4", "Dialect Studio и локален ИИ", "Лични и модулни диалекти, български „Сдев“, адаптери „Преведи“, ИИ анализатор."),
        ("5", "Домейни, хардуер и OCE", "Уеб, 2D графика, карти, 30 микроконтролера (10 232 библ.), GPU ML и OCE."),
        ("6", "Тестване, книги и версия 5.1.0", "88 + 209 автоматични теста, 2 книги (13 600+ реда) и 5-езичен сайт."),
    ]
    for i, (num, mtitle, mdesc) in enumerate(milestones):
        my = 1.68 + i * 0.86
        add_rect(s11, MARGIN_X, my, 6.55, 0.76, fill=WHITE, line=BORDER_LIGHT, rounded=True)
        add_pill(s11, MARGIN_X + 0.14, my + 0.20, 0.36, 0.36, text=num, fill=INK_BG, fg=LIME, size=11)
        add_textbox(
            s11, MARGIN_X + 0.62, my + 0.08, 5.78, 0.26,
            text=mtitle, font=FONT_HEADING, size=12, color=INK, bold=True,
        )
        add_textbox(
            s11, MARGIN_X + 0.62, my + 0.35, 5.78, 0.36,
            text=mdesc, font=FONT_BODY, size=10, color=MUTED_LIGHT,
        )

    # Right: 3 tech stack cards
    stack_cards = [
        (
            "УЕБ ПЛАТФОРМА И IDE",
            "React, TypeScript, Vite, Tailwind CSS, CodeMirror 6, Three.js, Supabase (профили, облачни файлове и класни стаи).",
            EMERALD,
        ),
        (
            "ЕЗИК, КОМПИЛАТОР И СРЕДИ",
            "SDEV (~650 файла), WebAssembly, WASI 0.2, нативна генерация за Linux и Windows (.exe), Node.js, Python, Electron, VS Code API.",
            LIME,
        ),
        (
            "ИИ, ХАРДУЕР И АЛГОРИТМИ",
            "WebGPU (WebLLM), Web Serial / WebUSB; двупроходна компилация, разпознаване на печатни грешки, авто-диференциране, OCE и безконфликтна синхронизация (Aho и др.; Nystrom).",
            EMERALD,
        ),
    ]
    for i, (stitle, sdesc, sacc) in enumerate(stack_cards):
        sy = 1.68 + i * 1.72
        add_card(
            s11, MARGIN_X + 6.85, sy, 5.28, 1.56,
            title=stitle, body_items=[("", sdesc)],
            accent_top=sacc, title_size=13, body_size=11, bullet_prefix="",
        )

    add_notes(
        s11,
        "Реализацията премина през шест основни етапа — от проектирането на V1 и V2, през написването на ядрото "
        "и постигането на пълно самокомпилиране, до IDE инструментите, диалектите, хардуерната поддръжка и книгите. "
        "Технологичният стек комбинира React, TypeScript, CodeMirror 6 и Three.js за уеб средата, WebAssembly и "
        "нативна генерация за изпълнението, WebGPU за локалния ИИ и WebUSB за микроконтролерите.",
    )

    # ── SLIDE 12: Документация, тестове и общност (Фиг. 4) ────────────────────
    s12 = prs.slides.add_slide(blank)
    add_chrome(
        s12, 12, "11 / ДОКУМЕНТАЦИЯ, КАЧЕСТВО И ОБЩНОСТ",
        "Две пълни книги, автоматични тестове и единно издание 5.1.0",
        "Постоянно качество чрез автоматизирани проверки и отворена учебна документация",
    )

    add_framed_screenshot(
        s12, images["image4.png"], MARGIN_X, 1.68, 6.85, 5.12,
        "Фиг. 4. Четец на документацията (/docs) — „The sdev Book“ (132 глави)",
    )

    right_s12 = [
        (
            "Книгата за SDEV (BG и EN)",
            [
                ("Над 13 600 реда код и текст:", "две пълни издания на български и английски език (PDF и Markdown)."),
            ],
            LIME,
        ),
        (
            "Автоматизирани тестови пакети",
            [
                ("Непрекъснат контрол:", "npm test, test:parity, test:oce-parity, test:understander-docs, test:ide-loading и test:native."),
            ],
            EMERALD,
        ),
        (
            "Централизирано издаване (5.1.0)",
            [
                ("Единна версия:", "release.json + npm run release синхронизира IDE, CLI, Desktop и VS Code."),
            ],
            EMERALD,
        ),
        (
            "Общност и кауза",
            [
                ("Разширения и дарения:", "студия /extensions и /libraries + страница /donate за благотворителни дарения към хора в нужда."),
            ],
            LIME,
        ),
    ]
    for i, (rt, ritems, racc) in enumerate(right_s12):
        ry = 1.68 + i * 1.30
        add_card(
            s12, MARGIN_X + 7.08, ry, 5.05, 1.18,
            title=rt, body_items=ritems,
            accent_top=racc, title_size=13, body_size=11, bullet_prefix="",
        )

    add_notes(
        s12,
        "Силен акцент в проекта е документацията: написани са две пълни книги — на български и на английски — "
        "с над 13 600 реда код и обяснения, достъпни директно в четеца на /docs, както и в PDF и Markdown. "
        "Качеството се пази от множество автоматизирани тестове, версията 5.1.0 се управлява централно от release.json, "
        "а платформата включва и благотворителна страница /donate в помощ на хора в нужда.",
    )

    # ── SLIDE 13: Стартиране и бъдещо развитие ────────────────────────────────
    s13 = prs.slides.add_slide(blank)
    add_chrome(
        s13, 13, "12 / ПРАКТИЧЕСКА РАБОТА И ПЛАНОВЕ",
        "Бърз старт, режими на работа и следващи стъпки",
        "Готов за работа в час, на състезание или в реални софтуерни проекти",
    )

    add_card(
        s13, MARGIN_X, 1.72, 6.25, 3.55,
        title="Как се стартира и използва?",
        badge="СТАРТ БЕЗ ИНСТАЛАЦИЯ",
        accent_top=EMERALD,
        body_items=[
            ("Онлайн веднага:", "отворете https://sdev.codes — без регистрация или инсталация."),
            ("Избор на режим (ред 1):", "#!sdev v2 (по подразбиране), #!sdev v1, #!dialect или !#ai."),
            ("Бързи клавиши:", "Ctrl+Enter за изпълнение (Ctrl+Shift+Enter без ИИ анализатора)."),
            ("Локално и в терминал:", "npm run dev (уеб), npm run desktop:dev (десктоп), node bin/sdev.mjs <файл.sdev> или самостоятелен .exe."),
        ],
        title_size=16, body_size=12,
    )

    add_card(
        s13, MARGIN_X + 6.53, 1.72, 5.60, 3.55,
        title="Постигнато и предстоящо",
        badge="РЕЗУЛТАТИ И РАЗВИТИЕ",
        dark=True, accent_top=LIME,
        body_items=[
            ("Реализирана екосистема:", "Web IDE, Desktop, CLI, VS Code, 2 книги, 5-езичен сайт, Light/Dark, модулни диалекти и адаптери „Преведи“."),
            ("Следващо — ARM64:", "добавяне на директна нативна компилация за ARM64 процесори."),
            ("Следващо — хардуер:", "нови виртуални сензори и компоненти в хардуерния симулатор."),
        ],
        title_size=16, body_size=12,
    )

    # Bottom command strip
    add_rect(s13, MARGIN_X, 5.52, USABLE_W, 1.24, fill=WARM_TINT, line=BORDER_LIGHT, rounded=True)
    add_textbox(
        s13, MARGIN_X + 0.24, 5.64, USABLE_W - 0.48, 0.28,
        text="БЪРЗИ КОМАНДИ ЗА РАЗРАБОТЧИЦИ И ПРЕПОДАВАТЕЛИ",
        font=FONT_MONO, size=10, color=EMERALD, bold=True,
    )
    add_textbox(
        s13, MARGIN_X + 0.24, 5.98, USABLE_W - 0.48, 0.64,
        text="npm i -g sdev-lang     |     node bin/sdev.mjs program.sdev     |     npm run release     |     https://sdev.codes",
        font=FONT_MONO, size=13, color=INK, bold=True,
    )

    add_notes(
        s13,
        "Започването е мигновено на sdev.codes: на първия ред избирате желания режим — v2, v1, личен диалект или "
        "!#ai — и натискате Ctrl+Enter. За напреднали има и пълен локален работен процес с CLI и компилация до .exe. "
        "В следващите издания планираме нативна компилация за ARM64 процесори и още виртуални сензори в хардуерния симулатор.",
    )

    # ── SLIDE 14: Заключение и демонстрация (DARK SLIDE) ──────────────────────
    s14 = prs.slides.add_slide(blank)
    set_bg(s14, INK_BG)
    add_rect(s14, 0, 0, SLIDE_W, 0.08, fill=LIME)

    add_pill(
        s14, MARGIN_X, 0.85, 4.6, 0.34,
        text="SDEV 5.1.0  •  HTTPS://SDEV.CODES",
        fill=LIME, fg=INK, size=10,
    )

    add_textbox(
        s14, MARGIN_X, 1.55, USABLE_W, 0.90,
        text="Един език. Всеки стил.",
        font=FONT_HEADING, size=50, color=RGBColor(0xF5, 0xF5, 0xF0), bold=True,
    )
    add_textbox(
        s14, MARGIN_X, 2.48, USABLE_W, 0.72,
        text="От първия ред на български до самохостващ се машинен код.",
        font=FONT_SERIF, size=27, color=LIME, italic=True,
    )

    add_textbox(
        s14, MARGIN_X, 3.45, 9.6, 0.80,
        text="Благодаря за вниманието! Готов съм за демонстрация на живо в SDEV IDE и за вашите въпроси.",
        font=FONT_BODY, size=17, color=MUTED_DARK,
    )

    # Summary pill bar
    closing_pills = [
        "26 говорими езика",
        "88 самокомпилации",
        "30 микроконтролера",
        "64 KB OCE",
        "0 външни зависимости",
    ]
    px = MARGIN_X
    for label in closing_pills:
        pw = 2.24
        add_pill(s14, px, 4.55, pw, 0.40, text=label, fill=INK_CARD, fg=EMERALD_DARK, size=11, line=BORDER_DARK)
        px += pw + 0.18

    # Author footer card
    add_rect(s14, MARGIN_X, 5.45, USABLE_W, 1.35, fill=INK_CARD, line=BORDER_DARK, rounded=True)
    add_rect(s14, MARGIN_X, 5.45, 0.08, 1.35, fill=LIME)
    tb_end = add_textbox(s14, MARGIN_X + 0.28, 5.62, USABLE_W - 0.56, 1.05)
    add_rich_paragraphs(
        tb_end.text_frame,
        [
            ("Автор:", "Сава Бойков Миланов, VII а клас, ПМГ „Христо Смирненски“, гр. Перник  (s.milanov2024@pmg-pernik.com)"),
            ("Ръководител:", "Кристияна Валериева Георгиева, учител по информатика и ИТ  (k.georgieva@pmg-pernik.com)"),
            ("Събитие:", "Национален есенен турнир по информационни технологии „Джон Атанасов“"),
        ],
        body_color=MUTED_DARK, title_color=RGBColor(0xF2, 0xF2, 0xEE), size=12, space_after=6, bullet_prefix="",
    )

    add_notes(
        s14,
        "Благодаря ви за вниманието! SDEV доказва, че един език може да бъде едновременно лесен за първия час "
        "по информатика на български и достатъчно мощен за самохостващ се компилатор, хардуер и каузален ИИ. "
        "С удоволствие ще покажа жива демонстрация на https://sdev.codes и ще отговоря на въпросите на журито.",
    )

    prs.save(out_path)


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    build_presentation(root / "sdev.docx", root / "SDEV_John_Atanasoff.pptx")
    print("Generated:", root / "SDEV_John_Atanasoff.pptx")
