import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from ai_features import extract_syllabus
from syllabus_structure import module_sections, parse_listed_syllabus

EXAMPLE = '''DOCUMENT: syllabus.txt
Module I: 12 lecture hours
Sets, Relation, and Functions, Finite Automata: DFA, NFA.
Module II: 9 lecture hours
Context Free Grammar, CNF, GNF, Space Complexity Classes (PSPACE and NPSPACE).
Name of Program Bachelor of Technology
CSET302 Automata Theory
Owning School School of Computer Science
'''


class SyllabusStructureTests(unittest.TestCase):
    def test_wrapped_modules_preserve_each_explicit_listed_topic(self):
        modules = parse_listed_syllabus(EXAMPLE)
        self.assertEqual([m['name'] for m in modules], ['Module I', 'Module II'])
        self.assertEqual([t['name'] for t in modules[0]['topics']], ['Sets', 'Relation', 'Functions', 'Finite Automata', 'DFA', 'NFA'])
        self.assertEqual([t['name'] for t in modules[1]['topics']], ['Context Free Grammar', 'CNF', 'GNF', 'Space Complexity Classes', 'PSPACE and NPSPACE'])
        self.assertNotIn('Bachelor', json.dumps(modules))

    def test_compound_concepts_are_not_arbitrarily_split(self):
        modules = parse_listed_syllabus('Module 1\nLeft and Right Associative Grammar, P, NP, and NP-completeness.')
        self.assertEqual([t['name'] for t in modules[0]['topics']], ['Left and Right Associative Grammar', 'P', 'NP', 'NP-completeness'])

    def test_module_splitter_recognizes_normal_whitespace(self):
        sections = module_sections(EXAMPLE)
        self.assertEqual(len(sections), 2)
        self.assertTrue(sections[0].startswith('Module I:'))
        self.assertTrue(sections[1].startswith('Module II:'))

    def test_prose_unstructured_multiple_sources_and_unbalanced_input_defer(self):
        for text in ('An unstructured syllabus', 'Module I\nExplain regular languages and grammar.',
                     'DOCUMENT: a.txt\n' + EXAMPLE, 'Module I\nSets, Functions, Grammar (CNF'):
            with self.subTest(text=text):
                self.assertIsNone(parse_listed_syllabus(text))

    def test_list_extraction_is_repeatable_without_ai(self):
        with TemporaryDirectory() as temporary:
            destination = Path(temporary) / 'syllabus_structure.json'
            with patch('ai_features.syllabus_file_path', return_value=destination), \
                 patch('ai_features.get_subject_context', return_value=EXAMPLE), \
                 patch('ai_features.get_subject_visual_parts', return_value=[]), \
                 patch('ai_features.call_ai') as ai:
                first = extract_syllabus('00000000-0000-0000-0000-000000000001', force=True)
                second = extract_syllabus('00000000-0000-0000-0000-000000000001', force=True)
            self.assertEqual(first['modules'], second['modules'])
            self.assertEqual(first['total_topics'], 11)
            self.assertEqual(first['extraction_method'], 'structured_text')
            self.assertEqual(json.loads(destination.read_text())['total_topics'], 11)
            ai.assert_not_called()

    def test_saved_manual_syllabus_is_not_automatically_overwritten(self):
        with TemporaryDirectory() as temporary:
            destination = Path(temporary) / 'syllabus_structure.json'
            saved = {'extraction_version': 2, 'modules': [{'name': 'Edited module', 'topics': [{'name': 'Edited topic', 'subtopics': []}]}]}
            destination.write_text(json.dumps(saved))
            with patch('ai_features.syllabus_file_path', return_value=destination), patch('ai_features.get_subject_context') as context:
                self.assertEqual(extract_syllabus('test'), saved)
                context.assert_not_called()

    def test_ai_fallback_processes_separate_modules(self):
        text = 'Module I\nExplain regular languages.\nModule II\nUnderstand complexity classes.'
        response = json.dumps({'modules': [{'name': 'Generated module', 'topics': [{'name': 'Topic', 'subtopics': []}]}]})
        with TemporaryDirectory() as temporary:
            with patch('ai_features.syllabus_file_path', return_value=Path(temporary) / 'syllabus.json'), \
                 patch('ai_features.get_subject_context', return_value=text), \
                 patch('ai_features.get_subject_visual_parts', return_value=[]), \
                 patch('ai_features.call_ai', return_value=response) as ai:
                result = extract_syllabus('test', force=True)
            self.assertEqual(ai.call_count, 2)
            self.assertEqual(result['extraction_method'], 'gemini')
            self.assertIn('Module I', ai.call_args_list[0].kwargs['user_prompt'])
            self.assertIn('Module II', ai.call_args_list[1].kwargs['user_prompt'])
