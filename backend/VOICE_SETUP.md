# Mimo voice across languages

Mimo always uses the existing ELEVENLABS_VOICE_ID across languages. Separate
language-specific voice IDs are no longer used or needed.

The default speech model is eleven_v3. Optional setting in backend/.env:

    ELEVENLABS_MULTILINGUAL_MODEL=eleven_v3

The response language starts in English. A separate classifier identifies natural
language changes from substantive sentences or meaningful phrases, or explicit
language requests. Natural switches require confidence >= 0.8; clear explicit
language requests bypass the confidence threshold when the target code is valid.
Common whole commands such as "Switch to Spanish", "reply in Bengali" and
"Punjabi mein bolo" are recognized locally before calling the classifier. Their
detection logs contain source=local_explicit_command. Other phrasing uses Gemini.
Response generation still needs Gemini connectivity, even for locally recognized
commands; this does not fix OS/network access errors such as WinError 10013.
Isolated words, formulas, technical vocabulary, unclear transcription and detection
failures retain the previous language. English is not permanently locked.
Confidence is a model-reported estimate, not a calibrated probability.

Each evaluated answer supplies its locked response language, including Romanized text.
Single-language speech sends a language hint. Mixed responses such as Hinglish
use automatic language handling so English words are not forced into Hindi.

Viva also generates separate speech_model_answer and speech_next_question fields,
which the backend joins into speech_text: the same full model answer and next
question, written for pronunciation in the selected language. Missing spoken fields
fall back to their displayed counterparts. Romanized non-English
words use native script for speech while English terms in mixed speech stay English.
Displayed content always uses readable Latin/Roman letters in the selected
language, even when the student's input uses a different script. This is
transliteration, not translation into English. Math is spoken in words; the fallback
math cleaner uses language-specific letter-a hints for English, Hindi and Bengali.
No voice settings, tone controls or voice IDs are overridden by this preparation.
The frontend falls back to displayed text if speech_text is missing or empty.

Restart the backend after changes. Compare English, Hindi, Hinglish and Bengali
samples. Accent quality depends on the selected voice, model and language.
Language hints are not accent training and cannot guarantee native pronunciation.
Romanized text may be less reliable than native-script text for pronunciation.

Backend console logs named elevenlabs_request contain the exact outbound text,
voice_id, model_id, requested language, mixed-language flag and request_id.
elevenlabs_response logs the matching request_id and HTTP status. Credentials
are not logged. These logs include the spoken answer text by design.

Separate viva_language_detection logs contain the classifier result, confidence,
previous language and selected response language. viva_response_language records
the selected and model-reported response languages under the same request ID.
Run check_viva_language_live.py with the backend virtual environment to check actual
English -> Hindi -> Bengali -> English responses (uses Gemini, no voice requests).

References:
- https://elevenlabs.io/docs/api-reference/text-to-speech/convert
- https://elevenlabs.io/docs/overview/models
