"""Conservative parsing of explicitly listed syllabus modules, without AI merging."""
import re

MODULE_HEADER = re.compile(r'(?im)^[ \t]*Module[ \t]+(?P<number>[IVXLCDM]+|\d+)\b[^\r\n]*')
ADMIN_LINE = re.compile(r'(?im)^[ \t]*(?:Name of Program\b|Owning School\b|Pre-requisites\b|DOCUMENT:|[A-Z]{2,}\d{3,}\b)')


def module_sections(text):
    matches = list(MODULE_HEADER.finditer(text))
    return [text[m.start():matches[i + 1].start() if i + 1 < len(matches) else len(text)].strip()
            for i, m in enumerate(matches)] or [text]


def parse_listed_syllabus(text):
    """Return modules only for a single, clearly comma-listed source.

    Colon headings and a single parenthesised label are retained as separate
    entries, matching the app's existing flat topic convention. Conjunctions
    within a topic are preserved; no inference of unstated concepts is made.
    """
    if text.count('DOCUMENT:') > 1:
        return None
    matches = list(MODULE_HEADER.finditer(text))
    if not matches:
        return None
    modules = []
    for i, header in enumerate(matches):
        body = text[header.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        admin = ADMIN_LINE.search(body)
        if admin:
            body = body[:admin.start()]
        body = ' '.join(body.split()).strip()
        if body.count(',') < 2 or body.count('(') != body.count(')'):
            return None
        # Do not interpret sentence-based prose or nested lists as a flat list.
        if re.search(r'[.!?]\s+[A-Z]', body) or re.search(r'\([^)]*\(', body):
            return None
        pieces = re.split(r',\s*(?![^()]*\))', body)
        topics = []
        seen = set()
        for piece in pieces:
            piece = re.sub(r'^and\s+', '', piece.strip(), flags=re.I).rstrip('.; ')
            # An explicit heading and its following named concept both count.
            for part in re.split(r'\s*:\s*', piece):
                parenthesis = re.fullmatch(r'([^()]+?)\s*\(([^()]+)\)', part)
                labels = list(parenthesis.groups()) if parenthesis else [part]
                for label in labels:
                    label = label.strip().rstrip('.; ')
                    if not label or len(label) > 200:
                        return None
                    key = label.casefold()
                    if key not in seen:
                        topics.append({'name': label, 'subtopics': []})
                        seen.add(key)
        if not topics:
            return None
        modules.append({'name': f'Module {header["number"]}', 'topics': topics})
    return modules
