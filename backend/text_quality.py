"""Reject damaged extraction instead of guessing mathematical content."""
import re
import unicodedata


def checked_text(text):
    text = unicodedata.normalize("NFC", text)
    mojibake = ("â†", "âˆ", "â‰", "Îµ", "Î£", "Î´", "Ã¢")
    if "\ufffd" in text or re.search(r"\(cid:\d+\)", text) or any(marker in text for marker in mojibake) or any(ord(c) < 32 and c not in "\n\r\t" for c in text) or any(0xE000 <= ord(c) <= 0xF8FF for c in text):
        raise ValueError("Unreadable symbols detected. Re-upload a searchable PDF or a document with embedded Unicode fonts; original mathematical text cannot be recovered safely.")
    return text
