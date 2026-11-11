"""Parse viva responses while preserving stray backslashes from model text."""

import json


def parse_viva_json(response: str) -> dict:
    clean = response.strip()
    if clean.startswith("```"):
        clean = clean.split("\n", 1)[1].rsplit("```", 1)[0].strip()
    # Models sometimes emit LaTeX such as \( or \Sigma inside JSON strings.
    # Repair only escapes rejected by the JSON decoder; leave valid ones intact.
    while True:
        try:
            data = json.loads(clean)
            break
        except json.JSONDecodeError as error:
            if error.msg != "Invalid \\escape":
                raise
            clean = clean[:error.pos] + "\\" + clean[error.pos:]
    if not isinstance(data, dict):
        raise ValueError("Expected a viva response object")
    return data
