"""Validate graph identities and labels without guessing transition semantics."""
from copy import deepcopy


def validate_diagram(spec):
    if not isinstance(spec, dict):
        raise ValueError("Diagram must be an object")
    spec = deepcopy(spec)
    kind = spec.get("type")
    if kind == "state_machine":
        nodes = spec.get("states")
        if not isinstance(nodes, list) or not 1 <= len(nodes) <= 24:
            raise ValueError("Expected 1-24 states")
        ids = nodes
        edges = spec.get("transitions")
        if not isinstance(spec.get("final_states"), list):
            raise ValueError("Missing final_states list")
    elif kind in ("flowchart", "parse_tree"):
        nodes = spec.get("nodes")
        if not isinstance(nodes, list) or not 2 <= len(nodes) <= 20 or not all(isinstance(n, dict) for n in nodes):
            raise ValueError("Expected 2-20 flowchart nodes")
        ids = [n.get("id") for n in nodes]
        edges = spec.get("edges")
    elif kind in ("tm_tape", "multi_tape", "two_stack", "chomsky", "pcp"):
        # Existing specialised specs remain compatible; renderer reports unsupported visuals.
        return spec
    else:
        raise ValueError("Unsupported diagram type")
    if not all(isinstance(n, str) and n.strip() for n in ids) or len(set(ids)) != len(ids):
        raise ValueError("Node IDs must be unique nonempty strings")
    if kind == "state_machine" and (spec.get("start_state") not in ids or any(n not in ids for n in spec["final_states"])):
        raise ValueError("Unknown start or final state")
    if not isinstance(edges, list) or len(edges) > 90:
        raise ValueError("Invalid edge list")
    for edge in edges:
        if not isinstance(edge, dict) or edge.get("from") not in ids or edge.get("to") not in ids:
            raise ValueError("Transition references an unknown node")
        if kind == "state_machine":
            # Accept explicit aliases, including numeric zero, but never infer epsilon.
            value = edge.get("symbol", edge.get("symbols", edge.get("label")))
            if isinstance(value, list) and value and all(isinstance(v, (str, int)) and str(v).strip() for v in value):
                value = ",".join(map(str, value))
            if not isinstance(value, (str, int)) or not str(value).strip():
                raise ValueError(f"Missing input symbol for {edge['from']} → {edge['to']}")
            edge["symbol"] = str(value)
    return spec
