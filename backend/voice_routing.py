"""Keep Mimo's voice identity while providing response-language hints."""

import os
import re
from speech_text import speech_text


def voice_options(text: str, language: str | None, mixed: bool = False) -> tuple[str, dict]:
    code = (language or '').lower().split('-')[0]
    if not re.fullmatch(r'[a-z]{2,3}', code):
        code = ''
    # Backward compatibility for callers that do not send language metadata.
    if not code and any('\u0980' <= char <= '\u09ff' for char in text):
        code = 'bn'
    default_voice = os.getenv('ELEVENLABS_VOICE_ID', '')
    # v3 supports a wider set of languages than Multilingual v2.
    model = os.getenv('ELEVENLABS_MULTILINGUAL_MODEL', 'eleven_v3')
    payload = {'text': speech_text(text, code or 'en'), 'model_id': model}
    # Let mixed speech auto-detect both languages instead of forcing one.
    if code and not mixed and model != 'eleven_multilingual_v2':
        payload['language_code'] = code
    return default_voice, payload
