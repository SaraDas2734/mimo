import json
import tempfile
import unittest
from copy import deepcopy
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
import ai_features as ai
from study_plan_dates import study_dates, validate_schedule


class StudyCalendarTests(unittest.TestCase):
    dates = ['2026-11-10', '2026-11-11']
    subject = '123e4567-e89b-42d3-a456-426614174000'

    def plan(self, count=2):
        return {'total_days': count, 'daily_hours': 3.0, 'overview': 'Study then revise',
                'days': [{'day_number': i + 1, 'focus_topics': ['Sets'],
                          'activities': ['Review sets and practise problems'], 'milestone': 'Review complete'}
                         for i in range(count)], 'revision_checklist': ['Recall definitions']}

    def test_two_days_excludes_exam_day(self):
        self.assertEqual(study_dates('2026-11-12', today=date(2026, 11, 10)), self.dates)

    def test_student_timezone_near_midnight(self):
        with patch('study_plan_dates.datetime') as clock:
            clock.now.side_effect = lambda tz: datetime(2026, 11, 9, 20, 0, tzinfo=timezone.utc).astimezone(tz)
            self.assertEqual(study_dates('2026-11-12', 330), self.dates)
            self.assertEqual(len(study_dates('2026-11-12', -300)), 3)

    def test_today_or_past_has_no_full_preparation_days(self):
        for exam in ['2026-11-10', '2026-11-09']:
            with self.assertRaises(ValueError):
                study_dates(exam, today=date(2026, 11, 10))

    def test_reject_seven_days_duplicate_numbers_and_exam_day(self):
        bad = [self.plan(7), self.plan(), self.plan(), self.plan()]
        bad[1]['days'][1]['day_number'] = 1
        bad[2]['days'][1]['date'] = '2026-11-12'
        bad[3]['daily_hours'] = 8
        for plan in bad:
            with self.assertRaises(ValueError):
                validate_schedule(plan, self.dates, 3)

    def test_dates_and_labels_are_authoritative(self):
        plan = validate_schedule(self.plan(), self.dates, 3)
        self.assertEqual([day['date'] for day in plan['days']], self.dates)
        self.assertIn('11 Nov 2026', plan['days'][1]['date_label'])

    def test_generation_repairs_bad_length_once_and_caps_revision_days(self):
        exam = {'id': 'exam', 'name': 'Midsem', 'date': '2026-11-12', 'resolved_topics': ['Sets']}
        with tempfile.TemporaryDirectory() as tmp, patch.object(ai, 'UPLOAD_DIR', Path(tmp)), patch.object(ai, 'load_exams', return_value=[exam]), patch.object(ai, 'get_subject_context', return_value=''), patch.object(ai, 'study_dates', return_value=self.dates), patch.object(ai, 'call_planner_ai', side_effect=[json.dumps(self.plan(7)), json.dumps(self.plan())]) as generate:
            result = ai.generate_study_plan(self.subject, 'exam', ai.StudyPlanPayload(revision_days=2))
            self.assertEqual(result['plan']['total_days'], 2)
            self.assertEqual(result['plan']['revision_days'], 1)
            self.assertEqual(generate.call_count, 2)
            self.assertIn('AVAILABLE STUDY DAYS: 2', generate.call_args.kwargs['user_prompt'])
            self.assertIn('RESERVED REVISION DAYS: 1', generate.call_args.kwargs['user_prompt'])
            self.assertIn('"total_days": 2', generate.call_args.kwargs['system_prompt'])
            self.assertTrue(ai.get_study_plan(self.subject, 'exam')['has_plan'])

    def test_failed_generation_preserves_old_file_and_does_not_trim(self):
        exam = {'id': 'exam', 'name': 'Midsem', 'date': '2026-11-12'}
        with tempfile.TemporaryDirectory() as tmp, patch.object(ai, 'UPLOAD_DIR', Path(tmp)), patch.object(ai, 'load_exams', return_value=[exam]), patch.object(ai, 'get_subject_context', return_value=''), patch.object(ai, 'study_dates', return_value=self.dates), patch.object(ai, 'call_planner_ai', return_value=json.dumps(self.plan(7))):
            path = Path(tmp) / self.subject / 'study_plans/exam.json'
            path.parent.mkdir(parents=True)
            old = json.dumps({'plan': self.plan(7)})
            path.write_text(old, encoding='utf-8')
            with self.assertRaises(HTTPException) as raised:
                ai.generate_study_plan(self.subject, 'exam', ai.StudyPlanPayload())
            self.assertEqual(raised.exception.status_code, 502)
            self.assertEqual(path.read_text(encoding='utf-8'), old)
            saved = ai.get_study_plan(self.subject, 'exam')
            self.assertFalse(saved['has_plan'])
            self.assertTrue(saved['needs_regeneration'])

    def test_one_day_reserves_zero_full_revision_days(self):
        exam = {'id': 'exam', 'name': 'Midsem', 'date': '2026-11-11'}
        with tempfile.TemporaryDirectory() as tmp, patch.object(ai, 'UPLOAD_DIR', Path(tmp)), patch.object(ai, 'load_exams', return_value=[exam]), patch.object(ai, 'get_subject_context', return_value=''), patch.object(ai, 'study_dates', return_value=self.dates[:1]), patch.object(ai, 'call_planner_ai', return_value=json.dumps(self.plan(1))):
            result = ai.generate_study_plan(self.subject, 'exam', ai.StudyPlanPayload(revision_days=2))
            self.assertEqual(result['plan']['revision_days'], 0)


if __name__ == '__main__':
    unittest.main()
