"""Follow clear substantive language changes; retain state for uncertain input."""

import re

SWITCH_CONFIDENCE = 0.8

LANGUAGE_NAMES = {
    'english': 'en', 'hindi': 'hi', 'bengali': 'bn', 'bangla': 'bn',
    'punjabi': 'pa', 'panjabi': 'pa', 'spanish': 'es', 'español': 'es',
    'french': 'fr', 'german': 'de', 'italian': 'it', 'portuguese': 'pt',
    'tamil': 'ta', 'telugu': 'te', 'marathi': 'mr', 'gujarati': 'gu',
    'kannada': 'kn', 'malayalam': 'ml', 'urdu': 'ur', 'arabic': 'ar',
    'japanese': 'ja', 'korean': 'ko', 'chinese': 'zh', 'mandarin': 'zh',
    'russian': 'ru', 'dutch': 'nl', 'turkish': 'tr', 'hinglish': 'hi',
}


def explicit_language_request(text: str) -> dict | None:
    """Recognize whole direct commands without needing the language-model API.

    Whole-command matching avoids negations, quoted commands and hypothetical
    examples. Unrecognized phrasing still goes through the existing classifier.
    """
    command = ' '.join(text.casefold().strip().rstrip('.!?।').split())
    names = '|'.join(re.escape(name) for name in LANGUAGE_NAMES)
    prefix = r'(?:(?:please|can you|could you)\s+)?(?:please\s+)?'
    patterns = [
        prefix + rf'(?:switch(?:\s+(?:back|language))?\s+to|(?:reply|respond|speak|answer|talk)\s+in|use)\s+(?P<language>{names})(?:\s+please)?',
        prefix + rf'(?P<language>{names})\s+(?:mein|me|vich)\s+(?:bolo|boliye|baat karo|jawab do)(?:\s+please)?',
    ]
    for pattern in patterns:
        match = re.fullmatch(pattern, command)
        if match:
            name = match['language']
            return {'language_code': LANGUAGE_NAMES[name], 'explicit_switch': True,
                    'mixed_language': name == 'hinglish', 'confidence': 1.0,
                    'source': 'local_explicit_command'}
    return None


def language_lock(previous: str, previous_mixed: bool, detection: dict, text: str | None = None) -> dict:
    previous = previous if re.fullmatch(r'[a-z]{2,3}', previous) else 'en'
    candidate = detection.get('language_code', '')
    confidence = detection.get('confidence', 0)
    valid_confidence = (
        type(confidence) in (int, float) and 0 <= confidence <= 1
    )
    # A classifier may label technical sentences as non-substantive despite
    # confidently recognizing their language. Independently count real words.
    meaningful = detection.get('substantive') is True
    if text is not None:
        # Devanagari/Bengali vowel marks split regex words; use whitespace tokens.
        words = [word for word in text.split() if sum(c.isalpha() for c in word) >= 2]
        cjk_letters = sum('\u4e00' <= char <= '\u9fff' or '\u3040' <= char <= '\u30ff' for char in text)
        meaningful = len(words) >= 3 or cjk_letters >= 6
    switch = (
        isinstance(candidate, str)
        and re.fullmatch(r'[a-z]{2,3}', candidate) is not None
        and (
            detection.get('explicit_switch') is True
            or (meaningful and valid_confidence and confidence >= SWITCH_CONFIDENCE)
        )
    )
    return {
        'language_code': candidate if switch else previous,
        'mixed_language': detection.get('mixed_language') is True if switch else previous_mixed,
        'language_confidence': confidence if valid_confidence else 0,
        'language_switch_accepted': bool(switch),
    }
