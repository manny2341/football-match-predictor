#!/usr/bin/env python3
"""Generate the public BankerAI handbook PDF.

Keep the section copy aligned with web/lib/handbook.ts. The browser audit
extracts the finished PDF and checks the product invariants that most often
drift: league coverage, settled-only performance, and the absence of public
ROI/profit claims.
"""
from __future__ import annotations

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
)


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web" / "public" / "bankerai-handbook.pdf"

INK = colors.HexColor("#102A43")
MUTED = colors.HexColor("#52606D")
GREEN = colors.HexColor("#0E9F6E")
PALE = colors.HexColor("#E8F8F2")
LINE = colors.HexColor("#D9E2EC")

SECTIONS = [
    (
        "START HERE",
        "What BankerAI is",
        [
            "BankerAI is a subscription information service. We publish statistical estimates of how likely each outcome in a football match is, and we publish how those estimates performed afterwards.",
            "We are not a bookmaker. We do not accept, hold or process bets. Nothing here is advice, a tip, or a guarantee. Every number on the site is the output of a model, and models are wrong regularly.",
            "You place your own bets with your own bookmaker, and the outcome is yours.",
        ],
    ),
    (
        "START HERE",
        "What we cover",
        [
            "The model is trained on 143,411 completed matches from 2012-2026 across 35 leagues. The amount of history varies by league.",
            "Coverage is not uniform. Some leagues carry richer source data than others, and a few are between seasons at any given time. If a league has no upcoming fixtures in the next 30 days, it will not appear in your picks. That is the season gate working, not a fault.",
        ],
    ),
    (
        "THE MODEL",
        "How a prediction is made",
        [
            "For each fixture the model reads pre-match features only - nothing that happened during or after the game - and produces a probability for every outcome it supports.",
            "A blended XGBoost and LightGBM classifier estimates the match result directly. A Poisson goals model estimates how many goals each side is likely to score, which supports markets such as Over/Under, both teams to score, and correct score.",
            "The output is a probability, not certainty. A 70% call is expected to be wrong three times in ten. That is the model working correctly, not failing.",
        ],
    ),
    (
        "THE MODEL",
        "What goes into it",
        [
            "Inputs include team strength, recent form, goals scored and conceded, head-to-head history, league-specific home advantage, rest days, fixture congestion, and bookmaker prices where the feed carries them.",
            "Where source data includes shots, BankerAI computes an expected-goals proxy from shot counts. It is not true expected goals from a shot-quality model. Where shot data is unavailable, the proxy falls back to goals and adds no independent shot-quality signal.",
            "Elo ratings are shown only where the current ratings feed covers the league. Where it does not, the reasoning panel says so instead of inventing a number.",
        ],
    ),
    (
        "THE MODEL",
        "Odds, edge and value",
        [
            "Fair odds are 1 divided by the model probability. They express the same estimate in odds form; they are not a price that BankerAI or a bookmaker promises to offer.",
            "Where the feed carries bookmaker prices, the system removes the embedded margin to estimate the market probability and compares it with the model. The difference is the edge.",
            "The model probability is deliberately shrunk toward the market rather than trusted outright. Being confident and being right are different things.",
        ],
    ),
    (
        "USING IT",
        "Reading a confidence score",
        [
            "The percentage on a pick is the model's probability that the selection lands. Labels such as Very high, High, Strong, Moderate, and Long-shot describe probability only.",
            "None means certain. An 85% pick loses roughly one time in seven; a 60% pick loses two times in five. Losing runs can occur inside a model that is behaving normally.",
        ],
    ),
    (
        "USING IT",
        "Accumulators and compounding",
        [
            "An accumulator combines several predictions. Every leg has to be right, and one wrong leg loses the whole slip.",
            "If five independent legs each had an 85% chance, their combined chance would be about 44%. This example explains probability; it is not a BankerAI performance claim.",
            "Accumulators are the highest-variance way to use these predictions. Longer slips offer larger potential payouts precisely because they land less often.",
        ],
    ),
    (
        "USING IT",
        "How we report performance",
        [
            "The Track Record is calculated from predictions published before kickoff and settled after the real result. Unsettled picks are excluded, losses remain visible, and the settled sample size appears beside the hit rate.",
            "BankerAI does not publish return on investment or profit figures because the historical record does not have complete bookmaker-price coverage. Fair odds are model estimates, not proof that a quoted customer price was available.",
            "Per-league and per-market settled breakdowns add detail without replacing the complete settled record.",
        ],
    ),
    (
        "USING IT",
        "What this cannot do",
        [
            "The model cannot tell you what will happen. It estimates how often each outcome would occur across many repetitions of a similar fixture.",
            "It may not know about a manager dismissed today, a rotated cup squad, or a player ruled out shortly before kickoff. Availability data exists for Premier League clubs only; there is no equivalent injury feed for the other supported leagues.",
            "It has no expected line-ups, weather feed, squad valuations, or live in-play adjustment. Where a screen has nothing real to show, it should say so.",
        ],
    ),
    (
        "USING IT",
        "Responsible use",
        [
            "BankerAI is for adults aged 18 and over. Gambling can be addictive and gambling losses are real losses.",
            "Only risk money you can afford to lose. Never chase a losing run by increasing stakes.",
            "If betting has stopped feeling like entertainment, stop and seek help from a qualified local support service or health professional. The Responsible Use page on the site explains practical next steps and the limits of what BankerAI can do.",
        ],
    ),
]


def _font(name: str, fallback: str) -> str:
    candidates = {
        "regular": [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ],
        "bold": [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ],
    }
    for candidate in candidates[name]:
        path = Path(candidate)
        if path.exists():
            font_name = f"BankerAI-{name}"
            pdfmetrics.registerFont(TTFont(font_name, str(path)))
            return font_name
    return fallback


REGULAR = _font("regular", "Helvetica")
BOLD = _font("bold", "Helvetica-Bold")


def on_page(canvas, doc):
    canvas.saveState()
    width, height = A4
    canvas.setStrokeColor(LINE)
    canvas.line(20 * mm, 17 * mm, width - 20 * mm, 17 * mm)
    canvas.setFillColor(MUTED)
    canvas.setFont(REGULAR, 8)
    canvas.drawString(20 * mm, 11 * mm, "BANKERAI HANDBOOK")
    canvas.drawRightString(width - 20 * mm, 11 * mm, f"{doc.page}")
    canvas.restoreState()


def build():
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    doc = BaseDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        leftMargin=22 * mm,
        rightMargin=22 * mm,
        topMargin=21 * mm,
        bottomMargin=23 * mm,
        title="BankerAI Handbook - How It Works",
        author="BankerAI",
        subject="How BankerAI generates and reports football predictions",
    )
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="body")
    doc.addPageTemplates(PageTemplate(id="content", frames=[frame], onPage=on_page))

    styles = getSampleStyleSheet()
    cover_kicker = ParagraphStyle(
        "CoverKicker", parent=styles["Normal"], fontName=BOLD, fontSize=11,
        leading=14, textColor=GREEN, alignment=TA_CENTER, spaceAfter=12,
    )
    cover_title = ParagraphStyle(
        "CoverTitle", parent=styles["Title"], fontName=BOLD, fontSize=34,
        leading=39, textColor=INK, alignment=TA_CENTER, spaceAfter=18,
    )
    cover_body = ParagraphStyle(
        "CoverBody", parent=styles["Normal"], fontName=REGULAR, fontSize=13,
        leading=20, textColor=MUTED, alignment=TA_CENTER,
    )
    group = ParagraphStyle(
        "Group", parent=styles["Normal"], fontName=BOLD, fontSize=9,
        leading=12, textColor=GREEN, spaceBefore=10, spaceAfter=4,
    )
    heading = ParagraphStyle(
        "Heading", parent=styles["Heading2"], fontName=BOLD, fontSize=18,
        leading=22, textColor=INK, spaceAfter=8,
    )
    body = ParagraphStyle(
        "Body", parent=styles["BodyText"], fontName=REGULAR, fontSize=10.5,
        leading=16, textColor=MUTED, spaceAfter=7,
    )
    note = ParagraphStyle(
        "Note", parent=body, fontName=BOLD, textColor=INK, backColor=PALE,
        borderColor=GREEN, borderWidth=0.5, borderPadding=10, spaceBefore=10,
    )

    story = [
        Spacer(1, 42 * mm),
        Paragraph("BANKERAI", cover_kicker),
        Paragraph("How the model works", cover_title),
        Paragraph(
            "A plain-language guide to the data, probabilities, limitations, "
            "published track record, and responsible use of BankerAI.",
            cover_body,
        ),
        Spacer(1, 18 * mm),
        Paragraph(
            "35 domestic leagues&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;143,411 training matches&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;Settled results only",
            note,
        ),
        Spacer(1, 52 * mm),
        Paragraph("Updated 26 September 2026", cover_body),
        PageBreak(),
    ]

    previous_group = None
    for index, (section_group, title, paragraphs) in enumerate(SECTIONS):
        if previous_group and section_group != previous_group:
            story.append(PageBreak())
        block = [Paragraph(section_group, group), Paragraph(title, heading)]
        block.extend(Paragraph(text, body) for text in paragraphs)
        story.append(KeepTogether(block))
        story.append(Spacer(1, 5 * mm))
        previous_group = section_group

    story.extend([
        Spacer(1, 8 * mm),
        Paragraph(
            "Verify the current settled record on bankerai.ng/track-record. "
            "Current plans and prices are shown on bankerai.ng/pricing.",
            note,
        ),
    ])
    doc.build(story)
    print(OUTPUT)


if __name__ == "__main__":
    build()
