from typing import Literal
from diagram_validation import validate_diagram

import hashlib
import io
import json
import re
import random
import time
from datetime import datetime
from pathlib import Path
from uuid import UUID
from xml.sax.saxutils import escape

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    PageBreak,
    KeepTogether,
    Table,
    TableStyle,
)

from ai_features import (
    UPLOAD_DIR,
    call_ai,
    extract_file_text,
)

router = APIRouter(
    prefix="/ai/study-guide",
    tags=["Smart Study Guide"],
)

GUIDE_VERSION = 7


def is_temporary_ai_error(error):
    """Retry temporary AI errors only."""
    if "key is not configured" in str(getattr(error, "detail", "")).lower():
        return False
    status = getattr(error, "status_code", None)
    response = getattr(error, "response", None)

    if status is None and response is not None:
        status = getattr(response, "status_code", None)

    if status in (429, 500, 502, 503, 504):
        return True

    if status in (400, 401, 403, 404, 422):
        return False

    name = type(error).__name__.lower()
    message = str(error).lower()

    return (
        any(
            word in name
            for word in (
                "servererror",
                "resourceexhausted",
                "timeout",
                "connectionerror",
            )
        )
        or any(
            word in message
            for word in (
                "503 unavailable",
                "429 resource_exhausted",
                "too many requests",
                "high demand",
                "temporarily unavailable",
                "rate limit",
                "connection reset",
                "timed out",
                "deadline exceeded",
            )
        )
    )


def call_ai_with_backoff(**kwargs):
    """Retry busy Gemini requests."""
    max_attempts = 4

    for attempt in range(max_attempts):
        try:
            return call_ai(**kwargs)

        except Exception as error:
            if getattr(error, 'recovery_handled', False):
                raise
            if not is_temporary_ai_error(error):
                raise

            if attempt == max_attempts - 1:
                if getattr(error, "status_code", None) == 429:
                    raise HTTPException(
                        429,
                        "Gemini rate limit or quota exceeded. Check your Gemini quota before retrying. Any completed sections are saved.",
                    ) from error
                raise HTTPException(
                    status_code=503,
                    detail=(
                        f"Gemini generation failed after several attempts: {getattr(error, 'detail', type(error).__name__)} "
                        "Any completed sections are saved. Wait about a minute, "
                        "then click Generate & Download PDF again to resume. "
                        "Do not use Regenerate, which starts fresh."
                    ),
                ) from error

            delay = (
                min(16, 2 ** (attempt + 1))
                + random.uniform(0, 0.5)
            )
            time.sleep(delay)


class GuideRequest(BaseModel):
    subject_id: str
    module_index: int | None = Field(
        default=None,
        ge=0,
    )
    study_mode: Literal["quick", "detailed"] = "detailed"
    force: bool = False
    subject_name: str | None = Field(
        default=None,
        max_length=120,
    )


def subject_folder(subject_id: str) -> Path:
    try:
        safe_id = str(UUID(subject_id))
    except (TypeError, ValueError):
        raise HTTPException(
            400,
            "Invalid subject ID",
        )

    folder = UPLOAD_DIR / safe_id

    if not folder.is_dir():
        raise HTTPException(
            404,
            "Subject not found",
        )

    return folder


def read_json(path: Path, default):
    try:
        return json.loads(
            path.read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        return default


def get_modules(folder: Path):
    syllabus = read_json(
        folder / "syllabus_structure.json",
        {},
    )

    modules = syllabus.get("modules", [])

    if not modules:
        raise HTTPException(
            422,
            "Extract the syllabus before generating a guide.",
        )

    return modules


def load_sources(folder: Path):
    materials = read_json(
        folder / "materials.json",
        [],
    )

    sources = []

    if not isinstance(materials, list):
        return sources

    for item in materials:
        if not isinstance(item, dict):
            continue

        category = str(
            item.get("category", "study")
        ).lower()

        if category == "syllabus":
            continue

        stored_name = item.get(
            "stored_name",
            "",
        )

        if (
            not isinstance(stored_name, str)
            or not stored_name
            or Path(stored_name).name != stored_name
        ):
            continue

        path = folder / stored_name

        if not path.is_file():
            continue

        try:
            text = extract_file_text(path)
        except Exception:
            continue

        if (
            not isinstance(text, str)
            or not text.strip()
        ):
            continue

        sources.append({
            "name": str(
                item.get("filename")
                or item.get("original_name")
                or stored_name
            ),
            "category": category,
            "text": text,
        })

    return sources


def find_relevant_context(topic_names, sources):
    """
    Select source excerpts using topic keywords.
    This is retrieval, not proof of coverage.
    """
    selected = []

    for source in sources:
        text = source["text"]

        chunks = [
            text[i:i + 5000]
            for i in range(0, len(text), 5000)
        ]

        scored = []

        for chunk in chunks:
            lower = chunk.lower()
            score = 0

            for topic in topic_names:
                name = topic.lower().strip()

                if name and name in lower:
                    score += 5

                else:
                    words = [
                        w
                        for w in re.findall(
                            r"[a-zA-Z]{4,}",
                            name,
                        )
                        if w not in {
                            "between",
                            "properties",
                            "introduction",
                            "concept",
                        }
                    ]

                    score += sum(
                        1
                        for word in words
                        if word in lower
                    )

            if score:
                scored.append(
                    (score, chunk)
                )

        scored.sort(
            key=lambda item: item[0],
            reverse=True,
        )

        for _, chunk in scored[:2]:
            selected.append({
                "name": source["name"],
                "category": source["category"],
                "text": chunk,
            })

    return selected[:12]

# ============================================================
# PART 2 — AI RESPONSE PARSING AND TOPIC GENERATION
# ============================================================

def parse_ai_json(raw):
    """
    Parse Gemini JSON output.
    Repair invalid backslash escapes when possible.
    """

    if isinstance(raw, dict):
        return raw

    if not isinstance(raw, str):
        raise ValueError(
            "AI returned an unsupported response type"
        )

    text = raw.strip()

    if text.startswith("```"):
        text = re.sub(
            r"^```(?:json)?\s*",
            "",
            text,
            flags=re.IGNORECASE,
        )
        text = re.sub(
            r"\s*```$",
            "",
            text,
        ).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # Repair invalid JSON backslash escapes.
    # Preserve valid escapes such as \n and \uXXXX.
    out = []
    in_string = False
    i = 0

    while i < len(text):
        ch = text[i]

        if ch == '"':
            # Only toggle on unescaped quotation marks.
            backslashes = 0
            j = i - 1

            while j >= 0 and text[j] == "\\":
                backslashes += 1
                j -= 1

            if backslashes % 2 == 0:
                in_string = not in_string

            out.append(ch)
            i += 1
            continue

        if in_string and ch == "\\":
            if i + 1 >= len(text):
                out.append("\\\\")
                i += 1
                continue

            following = text[i + 1]

            if following in '"\\/bfnrt':
                out.extend((ch, following))
                i += 2
                continue

            if (
                following == "u"
                and re.fullmatch(
                    r"[0-9a-fA-F]{4}",
                    text[i + 2:i + 6],
                )
            ):
                out.append(text[i:i + 6])
                i += 6
                continue

            out.append("\\\\")
            i += 1
            continue

        out.append(ch)
        i += 1

    try:
        return json.loads("".join(out))
    except json.JSONDecodeError as error:
        raise ValueError(
            f"AI returned invalid JSON: {error.msg}"
        ) from error


# ============================================================
# DIAGRAM INSTRUCTIONS
# ============================================================

DIAGRAM_INSTRUCTIONS = """
Generate topic-specific educational diagrams whenever a
diagram materially helps explain the concept.

Do not use generic flowcharts for every topic.

SUPPORTED DIAGRAM TYPES:

1. state_machine
For DFA, NFA, PDA or Turing Machine transitions.

Format:
{
  "type": "state_machine",
  "states": ["q0", "q1"],
  "start_state": "q0",
  "final_states": ["q1"],
  "transitions": [
    {"from": "q0", "to": "q1", "symbol": "0 → 1, R"}
  ],
  "caption": "Transition from q0 to q1"
}

For a Turing Machine, transition labels must specify
read symbol, write symbol and movement direction.

For a PDA, labels must specify input symbol,
stack symbol popped and stack replacement.

2. flowchart
For actual algorithms, conversion procedures,
proof strategies or computational steps.

Format:
{
  "type": "flowchart",
  "nodes": [
    {"id": "a", "label": "Start"},
    {"id": "b", "label": "Process"}
  ],
  "edges": [
    {"from": "a", "to": "b", "label": "next"}
  ],
  "caption": "Algorithm overview"
}

3. tm_tape
For Turing Machine tape and read/write head examples.

Format:
{
  "type": "tm_tape",
  "cells": ["0", "0", "1", "B", "B"],
  "head_position": 1,
  "state": "q0",
  "caption": "Head scanning the second cell"
}

head_position is zero-based.
Use a small number of cells, ideally 5 to 9.

4. multi_tape
For multi-tape Turing Machine architecture.

Format:
{
  "type": "multi_tape",
  "tapes": [
    {
      "label": "Tape 1",
      "cells": ["1", "0", "1", "B"],
      "head_position": 1
    },
    {
      "label": "Tape 2",
      "cells": ["1", "B", "B", "B"],
      "head_position": 1
    }
  ],
  "caption": "Two tapes with independent heads"
}

5. two_stack
For two-stack PDA architecture.

Format:
{
  "type": "two_stack",
  "stack1": ["Z0", "A", "B"],
  "stack2": ["Z0", "C"],
  "caption": "Two independent stacks"
}

Stack entries are ordered bottom to top.

6. chomsky
For Chomsky Hierarchy.

Format:
{
  "type": "chomsky",
  "caption": "Language classes and containment"
}

The renderer draws:
Regular ⊊ Context-Free ⊊ Context-Sensitive
⊊ Recursively Enumerable.

7. pcp
For Post Correspondence Problem domino tiles.

Format:
{
  "type": "pcp",
  "tiles": [
    {"top": "ab", "bottom": "a"},
    {"top": "b", "bottom": "ba"}
  ],
  "caption": "PCP domino tiles"
}

8. parse_tree
For a grammar derivation with explicitly supplied
parent-child relationships.

Format:
{
  "type": "parse_tree",
  "nodes": [
    {"id": "s", "label": "S"},
    {"id": "a", "label": "a"},
    {"id": "b", "label": "b"}
  ],
  "edges": [
    {"from": "s", "to": "a"},
    {"from": "s", "to": "b"}
  ],
  "caption": "Example parse tree"
}

IMPORTANT DIAGRAM RULES:

- A diagram must match its worked example.
- Do not fabricate machine transitions.
- Use diagrams for understanding, not decoration.
- Do not show a state machine unless transitions are valid.
- Do not confuse the regular-language pumping lemma
  (xyz) with the context-free pumping lemma (uvwxy).
- Use tm_tape for basic Turing Machine architecture.
- Use multi_tape for multi-tape Turing Machines.
- Use two_stack for multi-stack PDA explanations.
- Use chomsky for Chomsky Hierarchy.
- Use pcp for Post Correspondence Problem.
- If a topic needs no diagram, return null.
"""


# ============================================================
# TECHNICAL CORRECTNESS INSTRUCTIONS
# ============================================================

CORRECTNESS_INSTRUCTIONS = """
TECHNICAL ACCURACY REQUIREMENTS:

1. Use correct mathematical notation and terminology.
2. Prefer Unicode symbols over raw LaTeX.
3. Never output literal $\\lambda$, $\\Sigma$, or
   other LaTeX commands in prose.
4. Distinguish Turing-recognizable from decidable.
5. A Turing Machine cannot decide every undecidable problem.
6. Two-stack PDAs have Turing Machine computational power,
   but this does not make undecidable problems decidable.
7. Standard multi-tape, multi-head and nondeterministic
   Turing Machines have the same language-recognition power
   as standard deterministic Turing Machines.
8. Do not confuse computational power with efficiency.
9. Rice's Theorem concerns nontrivial semantic properties
   of Turing-recognizable languages.
10. A PCP example must not claim that no solution exists
    merely because one candidate sequence fails.
11. A worked example must have a correct final conclusion.
12. For Turing Machine transitions, ensure the read/write
    symbols and head directions are consistent.
13. For Chomsky Hierarchy, use the correct containment:
    Regular ⊊ CFL ⊊ CSL ⊊ RE.
14. Avoid claiming every language accepted by a TM is
    decidable; recognizable languages can be undecidable.
15. The Church-Turing Thesis is a thesis, not a
    mathematically proven theorem.
16. If an example cannot be verified, simplify it or
    omit its worked solution.
17. Avoid inaccurate analogies that imply incorrect
    computational capabilities.
18. Use accurate grammar-production restrictions.
19. Never invent source citations or past-year questions.
20. Prioritize correctness over visual complexity.
"""


# ============================================================
# GENERATE ONE GROUP OF TOPICS
# ============================================================

def generate_topic_group(module_name, topics, sources, study_mode="detailed"):

    names = [
        topic["name"]
        for topic in topics
        if isinstance(topic, dict)
        and isinstance(topic.get("name"), str)
    ]

    context = find_relevant_context(
        names,
        sources,
    )

    source_text = "\n\n".join(
        f"SOURCE: {item['name']}\n"
        f"CATEGORY: {item['category']}\n"
        f"CONTENT:\n{item['text']}"
        for item in context
    )

    depth_requirements = (
        "Quick Revision has a target of 80-120 words per topic, allowing more only for required subtopics. definition: one short accurate sentence. explanation: empty string unless a key concept cannot fit in the points. key_points: concise bullets covering EVERY subtopic, essential formula and comparison; these are the primary revision content. quick_example: one compact fully solved example of at most 25 words only when essential, otherwise empty. example/worked_solution/memory_trick: empty strings. exam_tips: at most one short trap. practice_questions/questions/revision: empty lists. diagrams: only essential subject visuals; do not add decorative flowcharts or repeat an equivalent transition table. Never drop topics, subtopics or essential formulas to meet the word target."
        if study_mode == "quick" else
        "definition: precise detailed definition. explanation: a thorough explanation, typically 200-400 words where the topic warrants it; include algorithms, procedures, formulas and comparisons. key_points: all important facts and common mistakes without arbitrary item limits. example: a representative worked problem. worked_solution: a STRING with numbered step-by-step reasoning and a checked conclusion. exam_tips: common mistakes and exam advice. practice_questions: 2-3 original relevant question strings, clearly separate from source questions. diagrams: useful subject-specific visuals."
    )

    prompt = f"""
MODULE: {module_name}

REQUIRED TOPICS:
{json.dumps(names, ensure_ascii=False)}

SYLLABUS DETAILS (cover every listed subtopic in both modes):
{json.dumps(topics, ensure_ascii=False)}

UPLOADED SOURCE EXCERPTS:
{source_text or "No relevant uploaded excerpts found."}

You are creating a CRISP, VISUAL, EXAM-READY
university study guide.

Return exactly one entry for EACH required topic.
Preserve the exact topic names.

CONTENT REQUIREMENTS:

{depth_requirements}
- memory_trick: useful mnemonic or empty string.
- revision: useful quick revision points.
- transition_table: only fully verified transitions.
- questions: verifiable uploaded source questions only.

Important concepts must not be omitted just
to reduce the page count.

{DIAGRAM_INSTRUCTIONS}

{CORRECTNESS_INSTRUCTIONS}

SYMBOLS:
Use Σ, Γ, δ, ε, ∅, ∈, ∪, ∩, →, ≤, ≥, ⊆, ∀, ∃.
Use q0 and q1 for state names if subscripts
are not reliably supported.
Do not output raw LaTeX.

Return ONLY valid JSON in this structure:

{{
  "topics": [
    {{
      "name": "Exact required topic name",
      "definition": "...",
      "explanation": "...",
      "key_points": ["..."],
      "example": "...",
      "quick_example": "",
      "worked_solution": "...",
      "memory_trick": "...",
      "exam_tips": ["..."],
      "revision": [],
      "transition_table": [],
      "diagram": null,
      "practice_questions": [],
      "questions": []
    }}
  ]
}}
"""

    prompt += "\nInclude practice_questions: a list of original practice question strings for detailed mode; empty for quick mode.\n"
    prompt += "\nSTUDY MODE (overrides depth limits above):\n" + (
        "Quick Revision: cover EVERY required topic with short definitions, concise bullets, essential formulas, comparisons, compact examples only where needed, necessary diagrams and exam tips. Avoid repetition and lengthy explanations."
        if study_mode == "quick" else
        "Detailed Study: cover EVERY required topic thoroughly. Ignore the short word limits above. Give detailed explanations, algorithms and procedures, step-by-step worked solutions, formulas, comparisons, common mistakes, exam tips and relevant practice questions. Do not claim generated practice questions came from uploads."
    )

    system_prompt = (
        "You are mimo, a concise and accurate "
        "university study guide author. "
        "Generate topic-specific diagrams where useful. "
        "Return a valid JSON object only. "
        "Use Unicode mathematical symbols instead "
        "of LaTeX commands. "
        "Never fabricate citations or attribute generated questions to uploaded sources."
    )

    parsed = None
    last_error = None

    # Retry malformed JSON for this group only.
    for attempt in range(3):

        response = call_ai_with_backoff(
            system_prompt=system_prompt,
            user_prompt=prompt + (
                "\nYour previous response was invalid JSON. "
                "Return strictly valid JSON."
                if attempt else ""
            ),
            json_mode=True,
        )

        try:
            parsed = parse_ai_json(response)

            if (
                not isinstance(parsed, dict)
                or not isinstance(
                    parsed.get("topics"),
                    list,
                )
            ):
                raise ValueError(
                    "Missing topics list in AI response"
                )

            break

        except (ValueError, TypeError) as error:
            last_error = error
            parsed = None

    if parsed is None:
        raise HTTPException(
            502,
            (
                "Study guide generation failed "
                f"after 3 attempts: {last_error}"
            ),
        )

    generated = parsed["topics"]

    by_name = {
        str(item.get("name", "")).casefold(): item
        for item in generated
        if isinstance(item, dict)
    }

    result = []

    valid_sources = {
        source["name"]
        for source in context
    }

    for name in names:

        item = by_name.get(name.casefold())

        if not item:
            raise HTTPException(
                502,
                f"Missing generated topic: {name}",
            )

        questions = []

        for question in item.get("questions", []):
            if not isinstance(question, dict):
                continue

            source_name = question.get("source", "")
            question_text = question.get("question", "")

            if (
                source_name in valid_sources
                and isinstance(question_text, str)
                and question_text.strip()
            ):
                questions.append({
                    "question": question_text,
                    "source": source_name,
                })

        if item.get("diagram") is not None:
            try:
                item["diagram"] = validate_diagram(item["diagram"])
            except ValueError as error:
                raise HTTPException(502, f"Invalid diagram for {name}: {error}. Regenerate this guide.") from error

        if isinstance(item.get("worked_solution"), list):
            item["worked_solution"] = "\n".join(f"{i}. {step}" for i, step in enumerate(item["worked_solution"], 1))
        item["name"] = name
        item["questions"] = questions

        result.append(item)

    return result

# ============================================================
# PART 3 — MODULE GENERATION, CACHING AND PROGRESS
# ============================================================

def generate_module(folder, index, force=False, study_mode="detailed"):
    """
    Generate study-guide content for one module.

    Features:
    - Source-aware caching
    - Resume after temporary Gemini failures
    - Generate topics in small groups
    - Preserve syllabus topic order
    """

    modules = get_modules(folder)

    if index < 0 or index >= len(modules):
        raise HTTPException(
            404,
            "Module not found",
        )

    module = modules[index]

    topics = [
        topic
        for topic in module.get("topics", [])
        if isinstance(topic, dict)
        and isinstance(topic.get("name"), str)
        and topic["name"].strip()
    ]

    if not topics:
        raise HTTPException(
            422,
            "This module has no extracted topics.",
        )

    sources = load_sources(folder)

    # --------------------------------------------------------
    # CACHE DIRECTORY
    # --------------------------------------------------------

    cache_dir = folder / "study_guides"
    cache_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    cache_path = (
        cache_dir / f"module_{index + 1}_{study_mode}.json"
    )

    progress_path = (
        cache_dir
        / f"module_{index + 1}_{study_mode}.progress.json"
    )

    # --------------------------------------------------------
    # CACHE FINGERPRINT
    # --------------------------------------------------------

    # Regenerate when:
    # 1. GUIDE_VERSION changes
    # 2. Syllabus changes
    # 3. Uploaded study materials change

    fingerprint_data = {
        "version": GUIDE_VERSION,
        "study_mode": study_mode,
        "module": module,
        "sources": [
            {
                "name": source["name"],
                "category": source["category"],
                "text_hash": hashlib.sha256(
                    source["text"].encode("utf-8")
                ).hexdigest(),
            }
            for source in sources
        ],
    }

    fingerprint = hashlib.sha256(
        json.dumps(
            fingerprint_data,
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()

    # --------------------------------------------------------
    # RETURN VALID CACHED RESULT
    # --------------------------------------------------------

    cached = read_json(
        cache_path,
        {},
    )

    if (
        not force
        and cached.get("fingerprint") == fingerprint
        and isinstance(cached.get("topics"), list)
        and cached["topics"]
    ):
        return cached

    # --------------------------------------------------------
    # RESUME PREVIOUS INCOMPLETE GENERATION
    # --------------------------------------------------------

    if force:
        progress = {}
    else:
        progress = read_json(
            progress_path,
            {},
        )

    if progress.get("fingerprint") == fingerprint:
        generated_topics = progress.get(
            "topics",
            [],
        )
    else:
        generated_topics = []

    if not isinstance(generated_topics, list):
        generated_topics = []

    # Verify saved topics match the syllabus order.
    expected_names = [
        topic["name"]
        for topic in topics
    ]

    saved_names = [
        topic.get("name")
        for topic in generated_topics
        if isinstance(topic, dict)
    ]

    if (
        len(saved_names) != len(generated_topics)
        or saved_names
        != expected_names[:len(generated_topics)]
    ):
        generated_topics = []

    # --------------------------------------------------------
    # GENERATE IN BATCHES OF THREE
    # --------------------------------------------------------

    start_index = len(generated_topics)
    batch_size = 3

    while start_index < len(topics):

        group = topics[
            start_index:start_index + batch_size
        ]

        try:
            new_topics = generate_topic_group(
                module.get("name", f"Module {index + 1}"),
                group,
                sources,
                study_mode=study_mode,
            )
        except HTTPException as error:
            # Retry a smaller payload only after overload; do not repeat completed topics.
            if error.status_code == 503 and len(group) > 1 and is_temporary_ai_error(error):
                batch_size = 1
                continue
            raise HTTPException(
                error.status_code,
                f"{error.detail} Saved progress for this module: {len(generated_topics)}/{len(topics)} topics.",
                headers=error.headers,
            ) from error

        # Ensure the generated batch matches the syllabus.
        expected_group_names = [
            topic["name"]
            for topic in group
        ]

        received_group_names = [
            topic.get("name")
            for topic in new_topics
        ]

        if (
            received_group_names
            != expected_group_names
        ):
            raise HTTPException(
                502,
                "AI returned topics in an unexpected order.",
            )

        generated_topics.extend(
            new_topics
        )

        start_index += len(group)

        # ----------------------------------------------------
        # SAVE PROGRESS AFTER EACH BATCH
        # ----------------------------------------------------

        checkpoint = {
            "fingerprint": fingerprint,
            "topics": generated_topics,
        }

        temporary_progress = (
            progress_path.with_suffix(".tmp")
        )

        temporary_progress.write_text(
            json.dumps(
                checkpoint,
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

        temporary_progress.replace(
            progress_path
        )

    # --------------------------------------------------------
    # FINAL MODULE RESULT
    # --------------------------------------------------------

    result = {
        "module_index": index,
        "module_name": module.get(
            "name",
            f"Module {index + 1}",
        ),
        "fingerprint": fingerprint,
        "generated_at": datetime.now().isoformat(),
        "topics": generated_topics,
    }

    # --------------------------------------------------------
    # SAVE COMPLETED MODULE ATOMICALLY
    # --------------------------------------------------------

    temporary_cache = (
        cache_path.with_suffix(".tmp")
    )

    temporary_cache.write_text(
        json.dumps(
            result,
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    temporary_cache.replace(
        cache_path
    )

    # Completed successfully; checkpoint no longer needed.
    progress_path.unlink(
        missing_ok=True
    )

    return result


# ============================================================
# PDF FILE NAMING
# ============================================================

def clean_filename(name):
    """
    Convert a subject name into a safe PDF filename.
    """

    cleaned = re.sub(
        r"[^A-Za-z0-9]+",
        "_",
        str(name or ""),
    ).strip("_")

    return (
        cleaned[:65]
        or "Subject"
    )


# ============================================================
# VERIFY SOURCE-LINKED QUESTIONS
# ============================================================

def safe_source_questions(questions, sources):
    """
    Keep only questions actually present in
    uploaded source documents.

    This avoids falsely attributing AI-generated
    questions to uploaded PYQs or assignments.
    """

    lookup = {
        source["name"]: source["text"]
        for source in sources
    }

    def normalize(text):
        return re.sub(
            r"\s+",
            " ",
            str(text),
        ).strip().casefold()

    verified = []

    for question in questions or []:

        if not isinstance(question, dict):
            continue

        source_name = question.get(
            "source",
            "",
        )

        question_text = question.get(
            "question",
            "",
        )

        if source_name not in lookup:
            continue

        normalized_question = normalize(
            question_text
        )

        normalized_source = normalize(
            lookup[source_name]
        )

        if (
            len(normalized_question) >= 12
            and normalized_question in normalized_source
        ):
            verified.append(
                question
            )

    return verified

# ============================================================
# PART 4 — FASTAPI ENDPOINTS AND PDF INTEGRATION
# ============================================================

@router.get("/modules/{subject_id}")
def list_guide_modules(subject_id: str):
    """
    Return the available syllabus modules
    for a particular subject.
    """

    folder = subject_folder(subject_id)

    modules = get_modules(folder)

    return {
        "modules": [
            {
                "index": index,
                "name": module.get(
                    "name",
                    f"Module {index + 1}",
                ),
                "topic_count": len(
                    module.get("topics", [])
                ),
            }
            for index, module in enumerate(modules)
        ]
    }


@router.post("/generate")
def generate_guide(request: GuideRequest):
    """
    Generate and download a study-guide PDF.

    If module_index is None:
        Generate all modules.

    Otherwise:
        Generate only the selected module.

    The PDF is rendered by the separate
    mimo_study_guide_renderer.py file.
    """

    folder = subject_folder(
        request.subject_id
    )

    modules = get_modules(folder)

    # --------------------------------------------------------
    # SELECT MODULES
    # --------------------------------------------------------

    if request.module_index is None:
        indexes = list(
            range(len(modules))
        )

    else:
        if request.module_index >= len(modules):
            raise HTTPException(
                404,
                "Module not found",
            )

        indexes = [
            request.module_index
        ]

    # --------------------------------------------------------
    # GENERATE MODULE CONTENT
    # --------------------------------------------------------

    results = []

    for index in indexes:

        result = generate_module(
            folder,
            index,
            force=request.force,
            study_mode=request.study_mode,
        )

        results.append(result)

    # --------------------------------------------------------
    # PREPARE PDF TITLE
    # --------------------------------------------------------

    subject_name = (
        request.subject_name
        or "Subject"
    ).strip() or "Subject"

    if request.module_index is None:

        title = (
            f"{subject_name} - "
            "Complete Study Guide"
        )

    else:

        title = (
            f"{subject_name} - "
            f"{results[0]['module_name']} "
            "Study Guide"
        )

    # --------------------------------------------------------
    # USE UPDATED PDF RENDERER
    # --------------------------------------------------------

    title += " - " + ("Quick Revision" if request.study_mode == "quick" else "Detailed Study")

    try:
        from mimo_study_guide_renderer import (
            create_pdf as create_v2_pdf,
        )

        pdf = create_v2_pdf(
            results,
            title,
            subject_name,
            study_mode=request.study_mode,
        )

    except ImportError as error:
        raise HTTPException(
            status_code=500,
            detail=(
                "Study Guide PDF renderer could not "
                f"be imported: {error}"
            ),
        ) from error

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=(
                "Study Guide PDF generation failed: "
                f"{error}"
            ),
        ) from error

    # --------------------------------------------------------
    # GENERATE DOWNLOAD FILENAME
    # --------------------------------------------------------

    slug = clean_filename(
        subject_name
    )

    if request.module_index is None:

        filename = (
            f"{slug}_Complete_Study_Guide.pdf"
        )

    else:

        filename = (
            f"{slug}_Module_"
            f"{request.module_index + 1}"
            "_Study_Guide.pdf"
        )

    # --------------------------------------------------------
    # RETURN PDF
    # --------------------------------------------------------

    return StreamingResponse(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{filename}"'
            )
        },
    )
