import io
import json
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch

from pydantic import ValidationError
from pypdf import PdfReader
from diagram_validation import validate_diagram
from text_quality import checked_text
import smart_study_guide as guide
import mimo_study_guide_renderer as renderer


class StudyTests(unittest.TestCase):
    def machine(self):
        return {"type": "state_machine", "states": ["q0", "q1"], "start_state": "q0", "final_states": ["q1"], "transitions": [
            {"from": "q0", "to": "q0", "symbol": 0},
            {"from": "q0", "to": "q1", "symbols": ["1", "ε"]},
            {"from": "q1", "to": "q0", "label": "a,b"}]}

    def test_transition_preservation(self):
        result = validate_diagram(self.machine())
        self.assertEqual([e["symbol"] for e in result["transitions"]], ["0", "1,ε", "a,b"])

    def test_missing_symbol_rejected(self):
        spec = self.machine()
        del spec["transitions"][0]["symbol"]
        with self.assertRaisesRegex(ValueError, "Missing input symbol"):
            validate_diagram(spec)

    def test_graphviz_source(self):
        import graphviz
        captured = []
        def render(graph, **kwargs):
            captured.append(graph.source)
            return "test.png"
        with patch.object(graphviz.Digraph, "render", render):
            renderer.diagram_png(self.machine(), Path("."))
        for value in ["doublecircle", "arrowhead=normal", "q0 -> q0", "q1 -> q0", "1,ε", "_start -> q0"]:
            self.assertIn(value, captured[0])

    def test_distinct_nodes_same_label(self):
        spec = {"type": "flowchart", "nodes": [{"id": "a", "label": "Process"}, {"id": "b", "label": "Process"}], "edges": [{"from": "a", "to": "b", "label": "yes"}]}
        self.assertEqual(len(validate_diagram(spec)["nodes"]), 2)

    def test_unicode(self):
        text = "ε Σ δ ∅ → ≤ ≥ ∈ x² q₀"
        self.assertEqual(checked_text(text), text)
        for value in ["bad �", "(cid:123)", "\ue000", "Îµ", "â†’"]:
            with self.assertRaises(ValueError):
                checked_text(value)

    def test_mode_validation(self):
        self.assertEqual(guide.GuideRequest(subject_id="x").study_mode, "detailed")
        with self.assertRaises(ValidationError):
            guide.GuideRequest(subject_id="x", study_mode="unknown")

    def test_endpoint_mode_validation_and_pdf(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        app = FastAPI()
        app.include_router(guide.router)
        client = TestClient(app)
        self.assertEqual(client.post("/ai/study-guide/generate", json={"subject_id": "x", "study_mode": "bad"}).status_code, 422)
        with patch.object(guide, "subject_folder", return_value=Path(".")), patch.object(guide, "get_modules", return_value=[{"name": "M"}]), patch.object(guide, "generate_module", return_value={"module_name": "M", "topics": [{"name": "Sets", "definition": "A collection"}]}) as generate:
            for mode, title in [("quick", "Quick Revision"), ("detailed", "Detailed Study")]:
                response = client.post("/ai/study-guide/generate", json={"subject_id": "x", "subject_name": "Math", "study_mode": mode})
                self.assertEqual(response.status_code, 200)
                self.assertIn("application/pdf", response.headers["content-type"])
                self.assertIn(title, PdfReader(io.BytesIO(response.content)).metadata.title)
                self.assertEqual(generate.call_args.kwargs["study_mode"], mode)

    def test_mode_prompts_and_coverage(self):
        prompts = []
        def fake(**kwargs):
            prompts.append(kwargs["user_prompt"])
            return json.dumps({"topics": [{"name": "Sets", "definition": "A collection", "questions": []}]})
        with patch.object(guide, "call_ai_with_backoff", fake):
            for mode in ["quick", "detailed"]:
                result = guide.generate_topic_group("M", [{"name": "Sets"}], [], mode)
                self.assertEqual([t["name"] for t in result], ["Sets"])
        self.assertIn("Quick Revision", prompts[0])
        self.assertIn("step-by-step", prompts[1])
        self.assertNotEqual(prompts[0], prompts[1])

    def test_missing_topic_reported(self):
        with patch.object(guide, "call_ai_with_backoff", return_value='{"topics": []}'):
            with self.assertRaises(guide.HTTPException):
                guide.generate_topic_group("M", [{"name": "Sets"}], [])

    def test_cache_modes_are_separate(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "syllabus_structure.json").write_text(json.dumps({"modules": [{"name": "M", "topics": [{"name": "Sets"}]}]}), encoding="utf-8")
            with patch.object(guide, "generate_topic_group", side_effect=lambda *a, **kw: [{"name": "Sets", "explanation": kw["study_mode"]}]) as generate:
                self.assertEqual(guide.generate_module(folder, 0, study_mode="quick")["topics"][0]["explanation"], "quick")
                self.assertEqual(guide.generate_module(folder, 0, study_mode="detailed")["topics"][0]["explanation"], "detailed")
                guide.generate_module(folder, 0, study_mode="quick")
                self.assertEqual(generate.call_count, 2)

    def test_document_extraction(self):
        from ai_features import extract_file_text
        from docx import Document
        from pptx import Presentation
        from pptx.util import Inches
        text = "ε Σ δ ∅ → ≤ ≥ ∈ x² q₀"
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            doc = Document()
            doc.add_paragraph(text)
            doc.save(folder / "math.docx")
            ppt = Presentation()
            slide = ppt.slides.add_slide(ppt.slide_layouts[6])
            slide.shapes.add_textbox(Inches(1), Inches(1), Inches(6), Inches(1)).text = text
            ppt.save(folder / "math.pptx")
            (folder / "math.txt").write_text(text, encoding="utf-8")
            for suffix in ["docx", "pptx", "txt"]:
                self.assertIn(text, extract_file_text(folder / f"math.{suffix}"))
            (folder / "bad.txt").write_bytes(b"\xff")
            with self.assertRaises(guide.HTTPException):
                extract_file_text(folder / "bad.txt")

    def test_overload_splits_batch_and_saves_partial_progress(self):
        topics = [{"name": name} for name in ["A", "B", "C"]]
        calls = []
        def generate(module, group, sources, **kwargs):
            calls.append([t["name"] for t in group])
            if len(group) > 1 or group[0]["name"] == "B":
                raise guide.HTTPException(503, "Gemini overloaded")
            return [{"name": group[0]["name"]}]
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "syllabus_structure.json").write_text(json.dumps({"modules": [{"name": "M", "topics": topics}]}), encoding="utf-8")
            with patch.object(guide, "generate_topic_group", side_effect=generate):
                with self.assertRaises(guide.HTTPException) as raised:
                    guide.generate_module(folder, 0, study_mode="quick")
            self.assertIn("1/3 topics", raised.exception.detail)
            saved = json.loads((folder / "study_guides/module_1_quick.progress.json").read_text(encoding="utf-8"))
            self.assertEqual([t["name"] for t in saved["topics"]], ["A"])
            self.assertEqual(calls, [["A", "B", "C"], ["A"], ["B"]])
            with patch.object(guide, "generate_topic_group", return_value=[{"name": "B"}, {"name": "C"}]) as resumed:
                guide.generate_module(folder, 0, study_mode="quick")
                self.assertEqual([t["name"] for t in resumed.call_args.args[1]], ["B", "C"])

    def test_quota_and_missing_key_are_not_reported_as_overload(self):
        self.assertFalse(guide.is_temporary_ai_error(guide.HTTPException(503, "Gemini API key is not configured.")))
        with patch.object(guide, "call_ai", side_effect=guide.HTTPException(429, "quota exceeded")), patch.object(guide.time, "sleep"):
            with self.assertRaises(guide.HTTPException) as raised:
                guide.call_ai_with_backoff()
        self.assertEqual(raised.exception.status_code, 429)
        self.assertIn("quota", raised.exception.detail)

    def test_pdf_complete_text(self):
        text = "Detailed explanation. " * 100 + "END_OF_EXPLANATION"
        pdf = renderer.create_pdf([{"module_name": "Module", "topics": [{"name": "Unicode", "definition": "ε Σ δ ∅ → ≤ ≥ ∈ x² q₀", "explanation": text}]}], "Detailed Study")
        data = pdf.getvalue() if hasattr(pdf, "getvalue") else pdf
        reader = PdfReader(io.BytesIO(data))
        self.assertIn("END_OF_EXPLANATION", "".join(p.extract_text() for p in reader.pages))
        output = Path(__file__).resolve().parent.parent / "output/pdf"
        output.mkdir(parents=True, exist_ok=True)
        (output / "study-verification.pdf").write_bytes(data)

    def test_quantum_glyphs_use_fonts_with_real_coverage(self):
        text = "α|0⟩ + β|1⟩; ⟨ψ|ψ⟩ = 1; √2; q₀; ℏ; ⊗"
        paragraph = renderer.para(text, renderer.styles()["body"])
        for fragment in paragraph.frags:
            for char in getattr(fragment, "text", ""):
                self.assertIn(ord(char), renderer.pdfmetrics.getFont(fragment.fontName).face.charWidths)
        pdf = renderer.create_pdf([{"module_name": "Quantum", "topics": [{"name": "Qubits", "definition": text}]}], "Quantum")
        data = pdf.getvalue() if hasattr(pdf, "getvalue") else pdf
        self.assertIn(text, "".join(p.extract_text() for p in PdfReader(io.BytesIO(data)).pages))

    def test_quick_pdf_is_shorter_and_preserves_all_topics_and_key_formulas(self):
        topics = [{"name": f"Topic {i}", "definition": "A short definition.",
                   "key_points": ["Important formula: α|0⟩ + β|1⟩", "Essential comparison."],
                   "explanation": "A thorough explanation of the concept. " * 60,
                   "example": "Worked problem. " * 15, "worked_solution": "Full step-by-step reasoning. " * 25,
                   "exam_tips": ["Avoid this common mistake."]} for i in range(12)]
        readers = []
        for mode in ("quick", "detailed"):
            pdf = renderer.create_pdf([{"module_name": "M", "topics": topics}], mode, study_mode=mode)
            readers.append(PdfReader(io.BytesIO(pdf.getvalue())))
        self.assertLess(len(readers[0].pages), len(readers[1].pages))
        text = "".join(page.extract_text() for page in readers[0].pages)
        for topic in topics:
            self.assertIn(topic["name"], text)
        self.assertEqual(text.count("α|0⟩ + β|1⟩"), len(topics))


if __name__ == "__main__":
    unittest.main()
