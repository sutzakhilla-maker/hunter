"""Parse Rust with Tree-sitter and list leads: risky lines and which instructions reach value moves.

Everything here is a place to look, not a finding. Calls are matched by name only.
"""
import re

try:
    import tree_sitter_rust
    from tree_sitter import Language, Parser
except ImportError:  # the hunt still runs without it
    Parser = None

SINK = re.compile(r"(^|_)(transfer|mint_to|burn|close_account|invoke|invoke_signed|try_borrow_mut_lamports)($|_)")


def _walk(node):
    stack = [node]
    while stack:
        n = stack.pop()
        yield n
        stack.extend(reversed(n.children))


def _text(node):
    return node.text.decode("utf-8", "replace") if node else ""


def _attributes(node):
    out, prev = [], node.prev_named_sibling
    while prev is not None and prev.type in ("attribute_item", "line_comment", "block_comment"):
        out.append(_text(prev))
        prev = prev.prev_named_sibling
    return " ".join(out)


def _is_instruction(fn):
    node = fn.parent
    while node is not None:
        if node.type == "mod_item" and "#[program]" in _attributes(node):
            return any(c.type == "visibility_modifier" for c in fn.children)
        node = node.parent
    return False


def analyse(files):
    """files: {path: source}. Returns (functions, leads)."""
    parser = Parser(Language(tree_sitter_rust.language()))
    functions, leads = [], []
    for path, source in files.items():
        for node in _walk(parser.parse(source.encode()).root_node):
            where = f"{path}:{node.start_point[0] + 1}"
            if node.type == "function_item":
                calls = []
                for n in _walk(node):
                    if n.type == "call_expression":
                        target = n.child_by_field_name("function")
                        if target is not None and target.type == "generic_function":
                            target = target.child_by_field_name("function")
                        name = re.split(r"::|\.", _text(target))[-1].strip()
                        if name:
                            calls.append(name)
                functions.append({"name": _text(node.child_by_field_name("name")), "where": where,
                                  "calls": list(dict.fromkeys(calls)), "instruction": _is_instruction(node)})
            elif node.type in ("binary_expression", "compound_assignment_expr"):
                op = _text(node.child_by_field_name("operator")).rstrip("=")
                sides = [node.child_by_field_name("left"), node.child_by_field_name("right")]
                if op not in ("+", "-", "*") or all(s is None or s.type.endswith("_literal") for s in sides):
                    continue
                divided = op == "*" and any(
                    n.type == "binary_expression" and _text(n.child_by_field_name("operator")) == "/"
                    for s in sides if s is not None for n in _walk(s))
                label = "divides before multiplying" if divided else f"unchecked {op}"
                leads.append(f"{where}: {label}: {_text(node)[:100]}")
            elif node.type == "type_cast_expression":
                leads.append(f"{where}: cast: {_text(node)[:100]}")
            elif node.type == "field_declaration" and re.search(r"\b(UncheckedAccount|AccountInfo)\b", _text(node)):
                leads.append(f"{where}: unchecked account type: {_text(node)[:100]}")
    return functions, leads


def value_paths(functions):
    """Breadth-first search from each instruction to the first call that moves value."""
    by_name = {}
    for f in functions:
        by_name.setdefault(f["name"], []).append(f)
    paths = []
    for start in (f for f in functions if f["instruction"]):
        queue, seen = [(start, [start["name"]])], {start["where"]}
        while queue:
            fn, trail = queue.pop(0)
            sinks = [c for c in fn["calls"] if SINK.search(c)]
            if sinks:
                paths.append(f"{start['where']}: {' -> '.join(trail)} -> {sinks[0]}")
                break
            for name in fn["calls"]:
                for nxt in by_name.get(name, []):
                    if nxt["where"] not in seen:
                        seen.add(nxt["where"])
                        queue.append((nxt, trail + [name]))
    return paths


def summary(files, limit=64000):
    if Parser is None:
        return ""
    functions, leads = analyse(files)
    # Most telling first, so a cut drops the least useful lines.
    order = ("divides before", "unchecked account", "cast", "unchecked")
    leads.sort(key=lambda line: next(i for i, key in enumerate(order) if key in line))
    paths = value_paths(functions)
    parts = (["Instructions that can reach a value movement:"] + paths if paths else [])
    parts += (["Lines worth checking:"] + leads if leads else [])
    return "\n".join(parts)[:limit]
