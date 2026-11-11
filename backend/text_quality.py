"""Reject damaged extraction instead of guessing mathematical content."""
import re
import unicodedata
import codecs


def decode_text_file(data: bytes) -> str:
    """Decode declared Unicode encodings strictly, without guessing symbols."""
    if data.startswith((codecs.BOM_UTF32_LE, codecs.BOM_UTF32_BE)):
        return data.decode('utf-32', errors='strict')
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode('utf-16', errors='strict')
    value = data.decode('utf-8-sig', errors='strict')
    if '\x00' in value:
        raise ValueError('This text file contains NUL bytes and may use an undeclared encoding. Open the original file and save it as UTF-8, then upload it again.')
    return value


def checked_text(text):
    # Page/line separators carry layout, not mathematical meaning. PDF/Word
    # exports commonly retain them; treating them as corrupt symbols is wrong.
    text = text.lstrip('\ufeff')
    text = text.translate(str.maketrans({'\v': '\n', '\f': '\n', '\u0085': '\n', '\u2028': '\n', '\u2029': '\n'}))
    # Verified PDF-to-text artifact in the uploaded Automata syllabus. Repair
    # only this unambiguous term, never strip STX globally or guess operators.
    text = re.sub(r'\b(non)\x02(deterministic)\b', r'\1-\2', text, flags=re.IGNORECASE)
    text = unicodedata.normalize("NFC", text)
    mojibake = ("â†", "âˆ", "â‰", "Îµ", "Î£", "Î´", "Ã¢")
    if '\ufffd' in text:
        raise ValueError('The file contains replacement characters (U+FFFD), so some original text is already missing. Re-export the original document as UTF-8 text or a searchable PDF; renaming the file will not restore it.')
    if any(unicodedata.category(c) == 'Co' for c in text):
        raise ValueError('The file contains font-specific symbols that have no portable text meaning. Re-export the original with standard Unicode characters or upload a searchable PDF with embedded fonts. Mimo cannot safely guess these symbols.')
    if re.search(r"\(cid:\d+\)", text) or any(marker in text for marker in mojibake):
        raise ValueError('Unreadable symbols detected in extracted text. Re-export the original as UTF-8 text or a searchable PDF with embedded Unicode fonts; mathematical symbols cannot be reconstructed safely.')
    if any(unicodedata.category(c) == 'Cc' and c not in '\n\r\t' for c in text):
        raise ValueError('The file contains unsupported control characters. Open the original and save it as UTF-8 text, or re-export a searchable PDF.')
    return text
