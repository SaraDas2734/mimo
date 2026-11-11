"""Generate reproducible layout fixtures without reading uploads or calling AI."""
import io
from pathlib import Path
import pymupdf
from pypdf import PdfReader
from mimo_study_guide_renderer import create_pdf
from test_study_improvements import StudyTests

output = Path(__file__).resolve().parent.parent / "output/pdf"
output.mkdir(parents=True, exist_ok=True)
nfa = StudyTests().machine()
dfa = {"type": "state_machine", "states": ["even", "odd"], "start_state": "even", "final_states": ["even"], "transitions": [
    {"from": "even", "to": "even", "symbol": "0"},
    {"from": "odd", "to": "odd", "symbol": "0"},
    {"from": "even", "to": "odd", "symbol": "1"},
    {"from": "odd", "to": "even", "symbol": "1"}]}
flow = {"type": "flowchart", "nodes": [{"id": "a", "label": "Process"}, {"id": "b", "label": "Process"}, {"id": "c", "label": "Decision", "shape": "decision"}], "edges": [
    {"from": "a", "to": "b", "label": "next"}, {"from": "b", "to": "c", "label": "check"},
    {"from": "c", "to": "a", "label": "repeat"}, {"from": "c", "to": "b", "label": "retry"}]}
symbols = "ε Σ δ ∅ → ≤ ≥ ∈ x² q₀"
modules = [{"module_name": "Diagram verification", "topics": [
    {"name": "NFA", "definition": symbols, "diagram": nfa},
    {"name": "DFA: even number of ones", "diagram": dfa},
    {"name": "Flowchart with distinct nodes sharing a label", "diagram": flow}]}]
pdf = create_pdf(modules, "Diagram verification")
data = pdf.getvalue() if hasattr(pdf, "getvalue") else pdf
(output / "diagram-verification.pdf").write_bytes(data)
extracted = "".join(page.extract_text() for page in PdfReader(io.BytesIO(data)).pages)
for symbol in symbols.split():
    assert symbol in extracted, repr(symbol)
doc = pymupdf.open(stream=data, filetype="pdf")
for index, page in enumerate(doc, 1):
    page.get_pixmap(matrix=pymupdf.Matrix(1.3, 1.3)).save(str(output / f"verified-page-{index}.png"))
print(f"Rendered {len(doc)} pages; all representative Unicode symbols survived PDF extraction.")
