import codecs
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from fastapi import HTTPException
from text_quality import checked_text, decode_text_file
from ai_features import extract_file_text


class TextQualityTests(unittest.TestCase):
    def test_verified_automata_term_artifact_is_repaired_without_changing_math(self):
        text = 'Non\x02deterministic TMs, ε ∈ Σ, q₀ → q₁'
        self.assertEqual(checked_text(text), 'Non-deterministic TMs, ε ∈ Σ, q₀ → q₁')

    def test_other_stx_characters_are_not_silently_removed(self):
        for text in ('a\x02b', 'Unknown\x02symbol', 'Non\x02deterministically'):
            with self.subTest(text=repr(text)), self.assertRaises(ValueError):
                checked_text(text)

    def test_safe_page_separators_preserve_topics_and_math(self):
        source = 'Module 1\fSets A ∪ B\vModule 2\u0085DFA q₀ → q₁\u2028ε ∈ Σ\u2029Done'
        result = checked_text(source)
        self.assertEqual(result, 'Module 1\nSets A ∪ B\nModule 2\nDFA q₀ → q₁\nε ∈ Σ\nDone')

    def test_indic_joiners_and_unicode_math_are_preserved(self):
        text = 'বাংলা हिंदी क्\u200dष ε Σ ∅ ≤ ≥ x² q₀'
        self.assertEqual(checked_text(text), text)

    def test_explicit_unicode_encodings_decode_without_loss(self):
        text = 'Module 1\nSets ε ∈ Σ বাংলা'
        for encoding in ('utf-8', 'utf-8-sig', 'utf-16', 'utf-32'):
            with self.subTest(encoding=encoding):
                self.assertEqual(decode_text_file(text.encode(encoding)), text)

    def test_big_endian_unicode_boms_are_supported(self):
        text = 'Module 1 ε'
        for bom, encoding in [(codecs.BOM_UTF16_BE, 'utf-16-be'), (codecs.BOM_UTF32_BE, 'utf-32-be')]:
            self.assertEqual(decode_text_file(bom + text.encode(encoding)), text)

    def test_undeclared_nul_encoding_is_not_guessed(self):
        with self.assertRaisesRegex(ValueError, 'NUL bytes'):
            decode_text_file('Module 1'.encode('utf-16-le'))

    def test_damaged_or_ambiguous_math_stays_rejected(self):
        for text in ('Missing �', '(cid:42)', 'Private \ue000', 'Private \U000f0000', 'bad\x00symbol', 'bad\x1bsymbol'):
            with self.subTest(text=repr(text)), self.assertRaises(ValueError):
                checked_text(text)

    def test_real_extraction_accepts_formfeeds_and_bom_marked_utf16(self):
        with TemporaryDirectory() as temporary:
            file = Path(temporary) / 'stored-id.txt'
            for encoding in ('utf-8', 'utf-16', 'utf-32'):
                file.write_bytes('Module 1\fRelations ≤ ≥'.encode(encoding))
                self.assertEqual(extract_file_text(file), 'Module 1\nRelations ≤ ≥')

    def test_bad_file_error_uses_original_upload_name(self):
        with TemporaryDirectory() as temporary:
            file = Path(temporary) / 'stored-id.txt'
            file.write_text('Damaged �', encoding='utf-8')
            with self.assertRaises(HTTPException) as raised:
                extract_file_text(file, 'Automata syllabus.txt')
            self.assertEqual(raised.exception.status_code, 422)
            self.assertIn('Automata syllabus.txt', raised.exception.detail)
            self.assertIn('U+FFFD', raised.exception.detail)

    def test_invalid_bytes_are_never_silently_replaced(self):
        with self.assertRaises(UnicodeError):
            decode_text_file(b'\xffbad text')
