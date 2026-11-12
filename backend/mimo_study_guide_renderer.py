import os
import shutil
from diagram_validation import validate_diagram

"""mimo — Crisp Smart Study Guide PDF Renderer."""

import io
import re
import tempfile
import uuid
import unicodedata
import logging
from functools import lru_cache
from pathlib import Path
from xml.sax.saxutils import escape
from fontTools.ttLib import TTFont as FontToolsTTFont

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    PageBreak,
    Table,
    TableStyle,
    Image,
    Flowable,
    CondPageBreak,
    HRFlowable,
)

NAVY = colors.HexColor("#203B60")
TEAL = colors.HexColor("#187B86")
PALE = colors.HexColor("#EEF4F8")
GRAY = colors.HexColor("#586675")
PAGE_WIDTH = 595.28
logger = logging.getLogger("mimo.study_guide")


# ---------------------------------------------------------
# FONTS
# ---------------------------------------------------------

def _font_supports(path, char):
    try:
        ft = FontToolsTTFont(str(path), fontNumber=0)
        supported = any(ord(char) in table.cmap for table in ft['cmap'].tables)
        ft.close()
        return supported
    except Exception:
        return False


@lru_cache(maxsize=1)
def fonts():
    pairs = [
        ("C:/Windows/Fonts/DejaVuSans.ttf", "C:/Windows/Fonts/DejaVuSans-Bold.ttf"),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
    ]
    for regular, bold in pairs:
        if Path(regular).is_file() and Path(bold).is_file():
            if "MimoCrisp" not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont("MimoCrisp", regular))
                pdfmetrics.registerFont(TTFont("MimoCrispBold", bold))
            # On Windows, Arial does not include every math glyph.
            # Use Segoe UI Symbol for characters missing from the main font.
            symbol_paths = [
                "C:/Windows/Fonts/seguisym.ttf",
                "C:/Windows/Fonts/DejaVuSans.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            ]
            for path in symbol_paths:
                if Path(path).is_file():
                    if "MimoSymbols" not in pdfmetrics.getRegisteredFontNames():
                        pdfmetrics.registerFont(TTFont("MimoSymbols", path))
                    break
            math_font = Path("/usr/share/fonts/truetype/freefont/FreeSerif.ttf")
            if math_font.is_file() and "MimoMath" not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont("MimoMath", str(math_font)))
            return "MimoCrisp", "MimoCrispBold"
    raise RuntimeError("Arial or DejaVu Sans fonts required")


def styles():
    regular, bold = fonts()

    return {
        "title": ParagraphStyle(
            "mimo_title",
            fontName=bold,
            fontSize=19,
            leading=25,
            textColor=NAVY,
            spaceAfter=10,
        ),
        "subtitle": ParagraphStyle(
            "mimo_subtitle",
            fontName=regular,
            fontSize=9,
            leading=14,
            textColor=GRAY,
            spaceAfter=12,
        ),
        "module": ParagraphStyle(
            "mimo_module",
            fontName=bold,
            fontSize=14,
            leading=19,
            textColor=NAVY,
            spaceBefore=15,
            spaceAfter=11,
        ),
        "topic": ParagraphStyle(
            "mimo_topic",
            keepWithNext=True,
            fontName=bold,
            fontSize=12,
            leading=17,
            textColor=NAVY,
            spaceBefore=11,
            spaceAfter=5,
        ),
        "label": ParagraphStyle(
            "mimo_label",
            keepWithNext=True,
            fontName=bold,
            fontSize=9,
            leading=13,
            textColor=TEAL,
            spaceBefore=5,
            spaceAfter=2,
        ),
        "body": ParagraphStyle(
            "mimo_body",
            fontName=regular,
            fontSize=9.1,
            leading=14,
            spaceAfter=5,
        ),
        "small": ParagraphStyle(
            "mimo_small",
            fontName=regular,
            fontSize=8,
            leading=12,
            textColor=GRAY,
            spaceAfter=5,
        ),
        "cell": ParagraphStyle(
            "mimo_cell",
            fontName=regular,
            fontSize=8,
            leading=12,
        ),
        "cellhead": ParagraphStyle(
            "mimo_cellhead",
            fontName=bold,
            fontSize=8,
            leading=12,
            textColor=colors.white,
        ),
    }


# ---------------------------------------------------------
# MATHEMATICAL SYMBOLS
# ---------------------------------------------------------

MATH_WORDS = [
    (r"\\epsilon\b", "ε"),
    (r"\\Sigma\b", "Σ"),
    (r"\\sigma\b", "σ"),
    (r"\\delta\b", "δ"),
    (r"\\emptyset\b|\\varnothing\b", "∅"),
    (r"\\rightarrow\b|\\to\b", "→"),
    (r"\\infty\b", "∞"),
    (r"\\cup\b", "∪"),
    (r"\\cap\b", "∩"),
    (r"\\notin\b", "∉"),
    (r"\\in\b", "∈"),
    (r"\\subseteq\b", "⊆"),
    (r"\\subset\b", "⊂"),
    (r"\\leq\b", "≤"),
    (r"\\geq\b", "≥"),
    (r"\\forall\b", "∀"),
    (r"\\exists\b", "∃"),
    (r"\\Rightarrow\b", "⇒"),
    (r"\\leftrightarrow\b", "↔"),
    (r"\\times\b", "×"),
]


def math_text(value):
    text = unicodedata.normalize(
        "NFC", str(value or "")
    ).replace("\\\\", "\\").replace("\r\n", "\n").replace("\r", "\n").replace("\t", "    ")

    for pattern, symbol in MATH_WORDS:
        text = re.sub(pattern, lambda m: symbol, text)

    superscripts = {
        "0": "⁰",
        "2": "²",
        "3": "³",
    }

    text = re.sub(
        r"\^([023])\b",
        lambda m: superscripts[m.group(1)],
        text,
    )

    return text


def para(value, style):
    fonts()
    result = []
    normal = []
    def flush():
        if normal:
            result.append(escape("".join(normal)))
            normal.clear()
    for ch in math_text(value):
        if ch == "\n":
            flush()
            result.append("<br/>")
        elif ord(ch) not in pdfmetrics.getFont(style.fontName).face.charWidths:
            flush()
            fallback = next((name for name in ("MimoSymbols", "MimoMath")
                             if name in pdfmetrics.getRegisteredFontNames()
                             and ord(ch) in pdfmetrics.getFont(name).face.charWidths), None)
            if fallback:
                result.append(f'<font name="{fallback}">' + escape(ch) + '</font>')
            else:
                raise ValueError(f"PDF font has no glyph for U+{ord(ch):04X} ({ch}). Install a font covering this symbol rather than exporting an empty box.")
        else:
            normal.append(ch)
    flush()
    return Paragraph("".join(result), style)


def shorten(value, limit):
    value = str(value or "").strip()

    if len(value) <= limit:
        return value

    chunk = value[:limit]

    stop = max(
        chunk.rfind(". "),
        chunk.rfind("; "),
        chunk.rfind("\n"),
    )

    if stop >= limit // 2:
        return chunk[:stop + 1].strip()

    return chunk.rsplit(" ", 1)[0].strip() + "…"


# ---------------------------------------------------------
# TABLES
# ---------------------------------------------------------

def make_table(rows, s, max_width=493):
    if not rows:
        return None

    if not all(isinstance(row, (list, tuple)) for row in rows):
        return None

    count = max(len(row) for row in rows)

    if not count or count > 9:
        return None

    data = []

    for i, row in enumerate(rows[:45]):
        cell_style = s["cellhead"] if i == 0 else s["cell"]

        data.append([
            para(
                row[j] if j < len(row) else "",
                cell_style,
            )
            for j in range(count)
        ])

    t = Table(
        data,
        colWidths=[max_width / count] * count,
        repeatRows=1,
        hAlign="LEFT",
    )

    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        (
            "ROWBACKGROUNDS",
            (0, 1),
            (-1, -1),
            [colors.white, PALE],
        ),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        (
            "LINEBELOW",
            (0, 0),
            (-1, -1),
            0.25,
            colors.HexColor("#CFD8E0"),
        ),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))

    return t


# ---------------------------------------------------------
# TECHNICAL DIAGRAMS
# ---------------------------------------------------------

def diagram_png(spec, output_dir):
    """
    Render only structured state machines or flowcharts.
    Requires the optional graphviz Python package
    and Graphviz executable.
    """

    spec = validate_diagram(spec)
    # Windows installers may not update PATH for an already-running server.
    if not shutil.which("dot"):
        for root in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")):
            if root and (Path(root) / "Graphviz/bin/dot.exe").is_file():
                os.environ["PATH"] = str(Path(root) / "Graphviz/bin") + os.pathsep + os.environ.get("PATH", "")
                break
    try:
        from graphviz import Digraph, escape as graph_escape
    except ImportError:
        logger.info("Graphviz Python package not installed; using vector fallback")
        return None

    if not isinstance(spec, dict):
        return None

    kind = spec.get("type")

    g = Digraph(format="png")

    g.attr(
        bgcolor="white",
        dpi="180",
        pad=".15",
        rankdir="LR" if kind == "state_machine" else "TB",
        nodesep="0.55",
        ranksep="0.8",
        splines="spline",
        concentrate="false",
        overlap="false",
    )

    g.attr(
        "node",
        fontname="Arial",
        color="#203B60",
        fontsize="10",
    )

    g.attr("edge", fontname="Arial", fontsize="11", arrowsize="0.9", arrowhead="normal", penwidth="1.5")

    if kind == "state_machine":
        states = spec.get("states", [])
        edges = spec.get("transitions", [])

        if not isinstance(states, list):
            return None

        if not 1 <= len(states) <= 24:
            return None

        if not isinstance(edges, list) or len(edges) > 90:
            return None

        ids = {str(state) for state in states}

        if len(ids) != len(states):
            return None

        start = str(spec.get("start_state", ""))
        finals = {
            str(state)
            for state in spec.get("final_states", [])
        }

        if start not in ids or not finals.issubset(ids):
            return None

        for state in states:
            name = str(state)

            g.node(
                name,
                label=graph_escape(name),
                shape=(
                    "doublecircle"
                    if name in finals
                    else "circle"
                ),
                style="filled",
                fillcolor="#E2ECF5",
            )

        start_id = "_start"
        while start_id in ids:
            start_id += "_"
        g.node(start_id, label="", shape="point")
        g.edge(start_id, start)

        for edge in edges:
            if not isinstance(edge, dict):
                return None

            src = str(edge.get("from", ""))
            dst = str(edge.get("to", ""))

            if src not in ids or dst not in ids:
                return None

            g.edge(
                src,
                dst,
                label=graph_escape(str(edge["symbol"])),
            )

    elif kind in ("flowchart", "parse_tree"):
        nodes = spec.get("nodes", [])
        edges = spec.get("edges", [])

        if not isinstance(nodes, list):
            return None

        if not 2 <= len(nodes) <= 20:
            return None

        if not isinstance(edges, list) or len(edges) > 40:
            return None

        ids = {
            str(node.get("id"))
            for node in nodes
            if isinstance(node, dict)
        }

        if len(ids) != len(nodes):
            return None

        for node in nodes:
            shape = node.get("shape", "box")

            g.node(
                str(node["id"]),
                label=graph_escape(str(node.get("label", ""))),
                shape=(
                    "diamond"
                    if shape == "decision"
                    else "box"
                ),
                style="filled",
                fillcolor="#EEF4F8",
                fontname="Arial",
                margin="0.22,0.15",
            )

        seen_edges = set()
        for edge in edges:
            if not isinstance(edge, dict):
                return None

            src = str(edge.get("from", ""))
            dst = str(edge.get("to", ""))

            if src not in ids or dst not in ids:
                return None

            edge_label = str(edge.get("label", ""))
            key = (src, dst, edge_label)
            if key in seen_edges:
                continue
            seen_edges.add(key)
            g.edge(src, dst, label=graph_escape(edge_label))

    else:
        return None

    try:
        return Path(
            g.render(
                filename="diagram_" + uuid.uuid4().hex,
                directory=str(output_dir),
                cleanup=True,
            )
        )
    except Exception as exc:
        logger.warning("Graphviz render failed: %s; using vector fallback", exc)
        return None


# ---------------------------------------------------------
# DEPENDENCY-FREE SMALL DIAGRAM FALLBACK
# ---------------------------------------------------------

class SimpleDiagram(Flowable):

    def __init__(self, spec, width=470):
        super().__init__()

        self.spec = spec
        self.width = width
        self.kind = spec.get("type")
        self.height = (
            180 if self.kind == "state_machine"
            else max(145, 50 * len(spec.get("nodes", [])) + 25)
        )

    def draw(self):
        c = self.canv
        spec = self.spec

        c.setStrokeColor(NAVY)
        c.setFillColor(PALE)

        if self.kind == "state_machine":
            states = spec.get("states", [])

            if not 1 <= len(states) <= 6:
                return

            ids = [str(state) for state in states]

            if len(set(ids)) != len(ids):
                return

            start = str(spec.get("start_state", ""))
            finals = {
                str(state)
                for state in spec.get("final_states", [])
            }

            if start not in ids:
                return

            pos = {
                state: (
                    45 + i * (self.width - 90)
                    / max(len(ids) - 1, 1),
                    105,
                )
                for i, state in enumerate(ids)
            }

            for edge in spec.get("transitions", []):
                if not isinstance(edge, dict):
                    continue

                a = str(edge.get("from", ""))
                b = str(edge.get("to", ""))

                if a not in pos or b not in pos:
                    continue

                x1, y1 = pos[a]
                x2, y2 = pos[b]

                if a == b:
                    c.arc(
                        x1 - 17,
                        y1 + 14,
                        x1 + 17,
                        y1 + 50,
                        0,
                        180,
                    )

                    c.setFont(fonts()[0], 7)
                    c.drawCentredString(
                        x1,
                        y1 + 55,
                        math_text(edge.get("symbol", ""))[:16],
                    )
                    continue

                direction = 1 if x2 > x1 else -1
                offset = 12 if direction == 1 else -12

                c.line(
                    x1 + direction * 21,
                    y1 + offset,
                    x2 - direction * 21,
                    y2 + offset,
                )

                c.setFont(fonts()[0], 7)
                c.drawCentredString(
                    (x1 + x2) / 2,
                    y1 + offset + 5,
                    math_text(edge.get("symbol", ""))[:14],
                )

            for state, (x, y) in pos.items():
                c.setFillColor(PALE)
                c.circle(x, y, 21, stroke=1, fill=1)

                if state in finals:
                    c.circle(x, y, 17, stroke=1, fill=0)

                c.setFillColor(NAVY)
                c.setFont(fonts()[1], 8)

                c.drawCentredString(
                    x,
                    y - 3,
                    state[:9],
                )

            x, y = pos[start]
            c.line(x - 38, y, x - 23, y)

        elif self.kind == "flowchart":
            nodes = spec.get("nodes", [])

            if not 2 <= len(nodes) <= 5:
                return

            ids = [
                str(node.get("id"))
                for node in nodes
                if isinstance(node, dict)
            ]

            if len(ids) != len(nodes):
                return

            pos = {
                node_id: (
                    self.width / 2,
                    self.height - 30 - i * 43,
                )
                for i, node_id in enumerate(ids)
            }

            for edge in spec.get("edges", []):
                if not isinstance(edge, dict):
                    continue

                a = str(edge.get("from", ""))
                b = str(edge.get("to", ""))

                if a in pos and b in pos:
                    x1, y1 = pos[a]
                    x2, y2 = pos[b]

                    c.line(
                        x1,
                        y1 - 14,
                        x2,
                        y2 + 14,
                    )

            for node in nodes:
                x, y = pos[str(node["id"])]

                c.setFillColor(PALE)
                c.roundRect(
                    x - 130,
                    y - 13,
                    260,
                    26,
                    5,
                    stroke=1,
                    fill=1,
                )

                c.setFillColor(NAVY)
                c.setFont(fonts()[0], 8)

                label = math_text(node.get("label", ""))[:55]
                c.drawCentredString(x, y - 3, label)


def diagram_fallback(spec):
    if not isinstance(spec, dict):
        return None

    kind = spec.get("type")

    if kind == "state_machine":
        states = spec.get("states", [])

        if not isinstance(states, list):
            return None

        if not 1 <= len(states) <= 6:
            return None

        ids = {str(state) for state in states}

        if len(ids) != len(states):
            return None

        if str(spec.get("start_state")) not in ids:
            return None

        if not all(
            str(state) in ids
            for state in spec.get("final_states", [])
        ):
            return None

        transitions = spec.get("transitions", [])

        if not isinstance(transitions, list):
            return None

        for edge in transitions:
            if not isinstance(edge, dict):
                return None

            if str(edge.get("from")) not in ids:
                return None

            if str(edge.get("to")) not in ids:
                return None

        return SimpleDiagram(spec)

    if kind == "flowchart":
        # Never fall back to manually positioned boxes: loops overlap.
        # Graphviz is required for reliable flowchart layout.
        return None


    return None


def add_image(story, path, max_width=490, max_height=180):
    try:
        width, height = ImageReader(str(path)).getSize()

        scale = min(
            max_width / width,
            max_height / height,
            1,
        )

        story.append(
            Image(
                str(path),
                width=width * scale,
                height=height * scale,
                hAlign="CENTER",
            )
        )

    except Exception as error:
        raise ValueError("Could not embed diagram image") from error


# ---------------------------------------------------------
# PRACTICE QUESTIONS
# ---------------------------------------------------------

def is_real_question(question):
    if not isinstance(question, dict):
        return False

    value = str(question.get("question", "")).strip()

    if len(value) < 18:
        return False

    starters = (
        "define ",
        "explain ",
        "describe ",
        "prove ",
        "show ",
        "differentiate ",
        "compare ",
        "discuss ",
        "derive ",
        "construct ",
        "design ",
        "calculate ",
        "what ",
        "why ",
        "how ",
        "state ",
        "illustrate ",
        "write ",
        "find ",
        "give ",
        "list ",
    )

    return (
        "?" in value
        or value.lower().startswith(starters)
    )

def automatic_topic_diagram(topic_name):
    """
    Educational fallback diagrams for theory topics.
    Does not invent a state machine or transition table.
    """
    name = str(topic_name).lower()

    def flow(labels, caption):
        nodes = [
            {"id": f"n{i}", "label": label}
            for i, label in enumerate(labels)
        ]
        edges = [
            {"from": f"n{i}", "to": f"n{i+1}"}
            for i in range(len(nodes) - 1)
        ]
        return {
            "type": "flowchart",
            "nodes": nodes,
            "edges": edges,
            "caption": caption,
        }

    if "normalization" in name:
        return flow(
            [
                "Original CFG",
                "Remove useless symbols",
                "Eliminate epsilon productions",
                "Eliminate unit productions",
                "Check resulting grammar",
            ],
            "Common grammar simplification stages; "
            "recheck for symbols or rules introduced by earlier steps.",
        )

    if name.strip() == "cnf":
        return flow(
            [
                "Prepare CFG",
                "Handle epsilon and unit rules",
                "Replace terminals in mixed rules",
                "Split long productions",
                "Check A -> BC or A -> a",
            ],
            "CNF conversion overview.",
        )

    if name.strip() == "gnf":
        return flow(
            [
                "Prepare CFG",
                "Eliminate left recursion",
                "Substitute leading variables",
                "Check each production",
                "A -> a followed by variables",
            ],
            "GNF conversion overview.",
        )

    if "pumping lemma" in name:
        return flow(
            [
                "Assume L is regular",
                "Choose w in L with length >= p",
                "Consider all valid w = xyz splits",
                "Pump y (for example i = 0 or 2)",
                "Show the pumped string is not in L",
            ],
            "Regular-language pumping lemma: |xy| <= p, |y| >= 1.",
        )

    if "left derivation" in name:
        return flow(
            [
                "Start symbol S",
                "Select leftmost nonterminal",
                "Apply one production",
                "Repeat until terminals remain",
            ],
            "Leftmost derivation procedure. "
            "Rightmost derivation selects the rightmost nonterminal.",
        )

    if "ambiguity" in name:
        return flow(
            [
                "Choose a generated string",
                "Construct parse trees",
                "Compare distinct parse trees",
                "Two trees means ambiguity",
            ],
            "How to demonstrate grammar ambiguity.",
        )

    if "deterministic push" in name:
        return flow(
            [
                "Read input and stack top",
                "Choose unique valid move",
                "Update stack",
                "Continue or halt",
            ],
            "Conceptual DPDA operation, not a language-specific machine.",
        )

    if "non-deterministic push" in name:
        return flow(
            [
                "Read input and stack top",
                "Explore possible moves",
                "Update stack on each branch",
                "Accept if a branch succeeds",
            ],
            "Conceptual NPDA operation.",
        )

    return None


# ---------------------------------------------------------
# MAIN PDF GENERATOR
# ---------------------------------------------------------



class TopicIllustration(Flowable):
    """Deterministic subject-specific schematic; no Graphviz dependency."""
    def __init__(self, kind):
        Flowable.__init__(self)
        self.kind = kind
        self.width = 480
        self.height = 155 if kind != "hierarchy" else 175

    def draw(self):
        c = self.canv
        regular, bold = fonts()
        c.setStrokeColor(NAVY)
        c.setLineWidth(1)

        def label(x, y, value, size=9, strong=False):
            c.setFillColor(NAVY)
            c.setFont(bold if strong else regular, size)
            c.drawCentredString(x, y, str(value))

        def rect(x, y, w, h, fill=PALE):
            c.setFillColor(fill)
            c.roundRect(x, y, w, h, 4, stroke=1, fill=1)

        if self.kind in ("tape", "multi_tape", "single_sided", "multi_head"):
            rows = 2 if self.kind == "multi_tape" else 1
            for row in range(rows):
                y = 72 - row * 56 if rows == 2 else 67
                label(39, y + 14, f"Tape {row + 1}" if rows == 2 else "Tape", 8)
                for i in range(7):
                    x = 88 + i * 49
                    rect(x, y, 49, 33, colors.white)
                    symbol = ["0", "1", "0", "1", "B", "B", "..."][i]
                    if self.kind == "single_sided" and i == 0:
                        symbol = "LEFT"
                    label(x + 24, y + 11, symbol, 9)
                positions = [2] if self.kind != "multi_head" else [1, 4]
                if rows == 2:
                    positions = [1 + row]
                for index, pos in enumerate(positions):
                    x = 88 + pos * 49 + 24
                    c.line(x, y + 34, x, y + 47)
                    label(x, y + 50, f"Head {index+1}" if self.kind == "multi_head" else "Head", 8)
            label(240, 12, "Read / write symbol; move head L or R", 8)

        elif self.kind == "stacks":
            rect(184, 113, 112, 31)
            label(240, 124, "Finite control", 9, True)
            for x, name, vals in [(93, "Stack 1", ["A", "B", "Z"]), (309, "Stack 2", ["X", "Y", "Z"])]:
                label(x + 44, 95, name, 9, True)
                for i, value in enumerate(vals):
                    rect(x, 65 - i * 22, 88, 22, colors.white)
                    label(x + 44, 72 - i * 22, value)
                c.line(240, 113, x + 44, 100)
            label(240, 2, "Two independent stacks; example symbols are illustrative", 8)

        elif self.kind == "hierarchy":
            for x, y, w, h, text in [
                (18, 10, 444, 155, "Type 0: Recursively enumerable / TM"),
                (48, 22, 384, 115, "Type 1: Context-sensitive / LBA"),
                (78, 34, 324, 76, "Type 2: Context-free / PDA"),
                (108, 46, 264, 36, "Type 3: Regular / FA"),
            ]:
                rect(x, y, w, h, colors.white)
                label(x + w / 2, y + h - 14, text, 8)

        elif self.kind == "pcp":
            label(240, 134, "PCP: choose an index sequence", 10, True)
            for i, (top, bottom) in enumerate([("u1", "v1"), ("u2", "v2"), ("u3", "v3")]):
                x = 95 + i * 105
                rect(x, 66, 75, 58, colors.white)
                c.line(x, 95, x + 75, 95)
                label(x + 37, 104, top)
                label(x + 37, 78, bottom)
            label(240, 40, "Concatenate top strings and bottom strings", 9)
            label(240, 23, "A match requires both results to be identical", 9)

        elif self.kind == "branch":
            rect(186, 112, 108, 28)
            label(240, 122, "Start state", 9)
            for x, text in [(105, "Branch A"), (305, "Branch B")]:
                c.line(240, 112, x + 50, 77)
                rect(x, 47, 100, 30)
                label(x + 50, 58, text)
            label(240, 15, "Nondeterministic acceptance: any accepting branch", 8)

        elif self.kind == "universal":
            rect(15, 65, 130, 45)
            label(80, 90, "Encoded TM M", 9)
            label(80, 76, "+ input w", 9)
            rect(188, 65, 125, 45)
            label(250, 86, "Universal TM", 9, True)
            rect(354, 65, 110, 45)
            label(409, 86, "Simulate M", 9)
            c.line(145, 87, 188, 87)
            c.line(313, 87, 354, 87)
            label(240, 36, "Simulation follows the encoded machine's transitions", 8)


def illustration_for_topic(name):
    n = str(name).lower().replace('-', ' ')
    if 'chomsky hierarchy' in n: return 'hierarchy'
    if 'post correspondence' in n: return 'pcp'
    if 'multi stack' in n or 'two stack' in n: return 'stacks'
    if 'multi tape' in n: return 'multi_tape'
    if 'multi head' in n: return 'multi_head'
    if 'single sided' in n: return 'single_sided'
    if 'universal turing' in n: return 'universal'
    if 'non deterministic tm' in n or 'nondeterministic tm' in n: return 'branch'
    if n == 'turing machine' or 'definition and design' in n: return 'tape'
    return None

def append_quick_topic(story, topic, s, temp_dir):
    """Revision view: every topic and key point; expanded teaching stays in Detailed Study."""
    definition = topic.get("definition")
    if definition:
        story.append(para(definition, s["body"]))
    points = topic.get("key_points")
    if isinstance(points, list) and points:
        for point in points:
            if str(point).strip():
                story.append(para("• " + str(point), s["body"]))
    elif topic.get("explanation"):
        # Legacy data without revision points must retain substantive coverage.
        story.append(para(topic["explanation"], s["body"]))
    if topic.get("quick_example"):
        story.append(para("Example: " + str(topic["quick_example"]), s["body"]))
    tips = topic.get("exam_tips", [])
    if isinstance(tips, list) and tips:
        story.append(para("Exam: " + " • ".join(str(tip) for tip in tips), s["small"]))
    spec = topic.get("diagram")
    if isinstance(spec, dict):
        png = diagram_png(spec, temp_dir)
        if png:
            # Preserve relative aspect ratio and use rendered image dimensions.
            # Complex graphs retain more space so labels remain readable.
            count = len(spec.get("states", spec.get("nodes", [])))
            add_image(story, png, max_width=360 if count <= 5 else 480,
                      max_height=150 if count <= 5 else 260)
        else:
            story.append(para("Diagram unavailable for this visual; no substitute has been generated.", s["small"]))
    elif topic.get("transition_table"):
        transitions = topic["transition_table"]
        if isinstance(transitions, list) and isinstance(transitions[0], dict):
            keys = list(transitions[0])
            table = make_table([keys] + [[str(row.get(k, "")) for k in keys] for row in transitions if isinstance(row, dict)], s)
            if table:
                story.append(table)
    story.append(Spacer(1, 3))


def create_pdf(modules, title, subject_name="Subject", study_mode="detailed"):
    """
    Generate a compact study guide.

    Compatible with existing FastAPI integration:
        create_pdf(modules, title, subject_name)
    """

    s = styles()
    quick = study_mode == "quick"
    if quick:
        # Compact spacing without shrinking the body text below a readable size.
        s["body"].leading = 11.5
        s["body"].spaceAfter = 2
        s["topic"].spaceBefore = 7
        s["topic"].spaceAfter = 3
        s["topic"].fontSize = 11
        s["topic"].leading = 14
        s["module"].keepWithNext = True
        s["module"].spaceBefore = 10
        s["module"].spaceAfter = 5
    buf = io.BytesIO()

    doc = SimpleDocTemplate(
        buf,
        pagesize=(PAGE_WIDTH, 841.89),
        leftMargin=51,
        rightMargin=51,
        topMargin=49,
        bottomMargin=49,
        title=title,
        author="mimo",
    )

    story = [
        para(
            "mimo  /  SMART STUDY GUIDE",
            s["label"],
        ),
        para(title, s["title"]),
        para(
            "Crisp concepts | Visual learning | "
            "Memory cues | Exam checkpoints",
            s["small"],
        ),
        HRFlowable(
            width="100%",
            thickness=0.7,
            color=TEAL,
        ),
        Spacer(1, 9),
    ]

    with tempfile.TemporaryDirectory(
        prefix="mimo_crisp_"
    ) as temp_dir:

        for module_index, module in enumerate(modules):

            if module_index and not quick:
                story.append(PageBreak())

            story.append(
                para(
                    module.get("module_name", "Module"),
                    s["module"],
                )
            )

            for topic_index, topic in enumerate(
                module.get("topics", []),
                1,
            ):

                if not isinstance(topic, dict):
                    continue

                story.append(CondPageBreak(55 if quick else 110))

                story.append(
                    para(
                        f"{topic_index}. "
                        f"{topic.get('name', 'Topic')}",
                        s["topic"],
                    )
                )

                if quick:
                    append_quick_topic(story, topic, s, Path(temp_dir))
                    continue

                # CONCEPT / DEFINITION
                definition = topic.get("definition")

                if definition:
                    story.append(
                        para(
                            definition,
                            s["body"],
                        )
                    )

                # SHORT EXPLANATION
                explanation = topic.get("explanation")

                if explanation:
                    story.append(
                        para(
                            explanation,
                            s["body"],
                        )
                    )

                # IMPORTANT POINTS
                points = topic.get("key_points")

                if isinstance(points, list) and points:
                    story.append(
                        para("Must remember", s["label"])
                    )

                    for point in points:
                        if str(point).strip():
                            story.append(
                                para(
                                    "• " + point,
                                    s["body"],
                                )
                            )

                # WORKED EXAMPLE
                example = topic.get("example")
                solution = topic.get("worked_solution")

                if example:
                    story.append(
                        para("Worked example", s["label"])
                    )

                    story.append(
                        para(
                            example,
                            s["body"],
                        )
                    )

                if solution:
                    story.append(
                        para(
                            solution,
                            s["body"],
                        )
                    )

                # SUBJECT-SPECIFIC DIAGRAM
                spec = topic.get("diagram")
                if isinstance(spec, dict):
                    png = diagram_png(
                        spec,
                        Path(temp_dir),
                    )

                    vector = (
                        None
                        if png
                        else None
                    )

                    if not png and not vector:
                        story.append(para("Diagram unavailable: this visual requires a supported renderer and Graphviz (dot on PATH). The supplied diagram has not been replaced.", s["small"]))
                    if png or vector:
                        story.append(
                            para(
                                "Visual explanation",
                                s["label"],
                            )
                        )

                        if png:
                            add_image(
                                story,
                                png,
                                max_width=480,
                                max_height=400,
                            )
                        else:
                            story.append(vector)

                        if spec.get("caption"):
                            story.append(
                                para(
                                    shorten(
                                        spec["caption"],
                                        180,
                                    ),
                                    s["small"],
                                )
                            )

                # TRANSITION TABLE
                transitions = topic.get(
                    "transition_table"
                )

                if (
                    isinstance(transitions, list)
                    and transitions
                    and isinstance(transitions[0], dict)
                ):
                    keys = list(transitions[0])[:6]

                    rows = [keys]

                    for row in transitions[:18]:
                        if isinstance(row, dict):
                            rows.append([
                                str(row.get(key, ""))
                                for key in keys
                            ])

                    t = make_table(rows, s)

                    if t:
                        story.append(
                            para(
                                "Transition table",
                                s["label"],
                            )
                        )
                        story.append(t)

                # MEMORY TRICK
                trick = topic.get("memory_trick")

                if trick:
                    story.append(
                        para(
                            "Memory cue  •  "
                            + shorten(trick, 200),
                            s["body"],
                        )
                    )

                # EXAM TIPS
                tips = topic.get("exam_tips")

                if isinstance(tips, list) and tips:
                    story.append(
                        para(
                            "Exam checkpoint",
                            s["label"],
                        )
                    )

                    for tip in tips[:2]:
                        story.append(
                            para(
                                "• " + tip,
                                s["body"],
                            )
                        )

                if study_mode == "detailed":
                    for question in topic.get("practice_questions", []):
                        if isinstance(question, str) and question.strip():
                            story.append(para("Practice question (AI-generated)", s["label"]))
                            story.append(para(question, s["body"]))

                # PRACTICE QUESTION
                questions = [
                    question
                    for question in topic.get(
                        "questions", []
                    )
                    if is_real_question(question)
                ]

                if questions:
                    question = questions[0]

                    story.append(
                        para(
                            "Practice question",
                            s["label"],
                        )
                    )

                    story.append(
                        para(
                            shorten(
                                question.get("question", ""),
                                380,
                            ),
                            s["body"],
                        )
                    )

                    if question.get("source"):
                        story.append(
                            para(
                                "Source: "
                                + str(question["source"]),
                                s["small"],
                            )
                        )

                story.append(Spacer(1, 5))

        # A trailing spacer can spill onto an otherwise empty final page.
        while story and isinstance(story[-1], Spacer):
            story.pop()

        # PAGE FOOTER
        def footer(canvas, document):
            canvas.saveState()

            canvas.setStrokeColor(
                colors.HexColor("#D5DFE7")
            )

            canvas.line(51, 40, 544, 40)

            canvas.setFont(fonts()[0], 8)
            canvas.setFillColor(GRAY)

            canvas.drawString(
                51,
                27,
                "mimo | Smart Study Guide",
            )

            canvas.drawRightString(
                544,
                27,
                f"Page {document.page}",
            )

            canvas.restoreState()

        doc.build(
            story,
            onFirstPage=footer,
            onLaterPages=footer,
        )

    buf.seek(0)
    return buf
