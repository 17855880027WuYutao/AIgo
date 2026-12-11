"""Rank likely fault locations separately from the observed execution point."""
import ast
import io
import tokenize
from difflib import SequenceMatcher
from itertools import combinations, islice
from typing import NamedTuple
from time import perf_counter

from test_cases import accepted_result, case_key

MAX_TRIALS = 8
MAX_PAIRED_TRIALS = 3
TRIAL_WINDOW_SECONDS = .45


def token_lines(code):
    """Align nonempty source lines by tokens so spacing and comments do not create edits."""
    lines = {}
    for token in tokenize.generate_tokens(io.StringIO(code).readline):
        if token.type in (tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT,
                          tokenize.ENDMARKER, tokenize.COMMENT):
            continue
        lines.setdefault(token.start[0], []).append(token.string)
    return [(number, tuple(tokens)) for number, tokens in lines.items()]


class Edit(NamedTuple):
    start: int
    end: int
    replacement: tuple
    category: str
    structural: bool = False

    @property
    def line(self):
        return self.start + 1


def candidates(code, reference):
    student, model = code.splitlines(), reference.splitlines()
    left, right = token_lines(code), token_lines(reference)
    matching = SequenceMatcher(None, [tokens for _, tokens in left],
                               [tokens for _, tokens in right], autojunk=False)
    if matching.ratio() < .60:
        return
    if len(left) == len(right):
        changed = [(line, ref_line) for (line, tokens), (ref_line, ref_tokens) in zip(left, right)
                   if tokens != ref_tokens]
        if 0 < len(changed) <= 3 and all(
            student[line - 1][:len(student[line - 1]) - len(student[line - 1].lstrip())]
            == model[ref_line - 1][:len(model[ref_line - 1]) - len(model[ref_line - 1].lstrip())]
            for line, ref_line in changed
        ):
            for line, ref_line in changed:
                yield Edit(line - 1, line, (model[ref_line - 1],), "语句差异")
            return

    for tag, start, end, ref_start, ref_end in matching.get_opcodes():
        if tag == "replace" and end - start == ref_end - ref_start and end - start <= 3:
            for (line, _), (ref_line, _) in zip(left[start:end], right[ref_start:ref_end]):
                before = student[line - 1]
                after = model[ref_line - 1]
                indent = before[:len(before) - len(before.lstrip())]
                if indent != after[:len(after) - len(after.lstrip())]:
                    continue
                yield Edit(line - 1, line, (after,), "语句差异")
        elif tag == "insert" and ref_end - ref_start == 1 and 0 < start < len(left):
            line = left[start][0]
            yield Edit(line - 1, line - 1, (model[right[ref_start][0] - 1],), "此处附近可能缺了一步")
        elif tag == "delete" and end - start == 1:
            line = left[start][0]
            yield Edit(line - 1, line, (), "此处存在额外步骤")


def structural_candidates(code, reference):
    """Align statements within their AST suites and suggest bounded source edits."""
    student, model = code.splitlines(), reference.splitlines()

    def body_fields(node):
        return {name: value for name, value in ast.iter_fields(node)
                if name in ('body', 'orelse', 'finalbody') and isinstance(value, list)
                and all(isinstance(item, ast.stmt) for item in value)}

    def span(node, lines):
        start, end = node.lineno - 1, node.end_lineno
        # Avoid replacing another statement on the same physical line.
        prefix = lines[start].encode()[:node.col_offset]
        suffix = lines[end - 1].encode()[node.end_col_offset:].lstrip()
        if not prefix.strip() and (not suffix or suffix.startswith(b'#')):
            return start, end
        return None

    def indent(line):
        return line[:len(line) - len(line.lstrip())]

    def match_suite(left, right):
        matching = SequenceMatcher(None, [ast.dump(node) for node in left],
                                   [ast.dump(node) for node in right], autojunk=False)
        for tag, start, end, ref_start, ref_end in matching.get_opcodes():
            if tag == 'replace' and end - start == ref_end - ref_start and end - start <= 3:
                for old, new in zip(left[start:end], right[ref_start:ref_end]):
                    old_suites, new_suites = body_fields(old), body_fields(new)
                    if old_suites or new_suites:
                        if type(old) is not type(new) or old_suites.keys() != new_suites.keys():
                            continue
                        if isinstance(old, (ast.FunctionDef, ast.AsyncFunctionDef)) and old.name != new.name:
                            continue
                        if (isinstance(old, (ast.If, ast.While, ast.For)) and
                                old.body[0].lineno > old.lineno and new.body[0].lineno > new.lineno and
                                indent(student[old.lineno - 1]) == indent(model[new.lineno - 1])):
                            old_head = [ast.dump(value) for field, value in ast.iter_fields(old)
                                        if field not in old_suites and isinstance(value, ast.AST)]
                            new_head = [ast.dump(value) for field, value in ast.iter_fields(new)
                                        if field not in new_suites and isinstance(value, ast.AST)]
                            if old_head != new_head:
                                yield Edit(old.lineno - 1, old.lineno, (model[new.lineno - 1],),
                                           '分支条件' if isinstance(old, ast.If) else '循环条件', True)
                        for field, suite in old_suites.items():
                            yield from match_suite(suite, new_suites[field])
                        continue
                    a, b = span(old, student), span(new, model)
                    if a and b and indent(student[a[0]]) == indent(model[b[0]]):
                        kinds = {ast.Return: '返回表达式', ast.Assign: '赋值语句', ast.AugAssign: '更新表达式'}
                        yield Edit(*a, tuple(model[b[0]:b[1]]), kinds.get(type(old), '语句结构'), True)
            elif tag == 'insert' and ref_end - ref_start == 1 and left:
                new = right[ref_start]
                anchor = left[min(start, len(left) - 1)]
                anchor_span, new_span = span(anchor, student), span(new, model)
                if (anchor_span and new_span and not body_fields(new) and
                        indent(student[anchor_span[0]]) == indent(model[new_span[0]])):
                    at = anchor_span[0] if start < len(left) else anchor_span[1]
                    yield Edit(at, at, tuple(model[new_span[0]:new_span[1]]), '此处附近可能缺少一步', True)
            elif tag == 'delete' and end - start == 1 and not body_fields(left[start]):
                old_span = span(left[start], student)
                if old_span:
                    yield Edit(*old_span, (), '额外语句', True)

    yield from match_suite(ast.parse(code).body, ast.parse(reference).body)


def overwritten_attribute(code, edits):
    """Identify a read of an attribute after one of the implicated lines overwrites it."""
    if len(edits) != 2:
        return None
    lines = {node.lineno: node for node in ast.walk(ast.parse(code))
             if isinstance(node, ast.Assign) and len(node.targets) == 1}
    write, read = (lines.get(edit.line) for edit in edits)
    if (write and read and isinstance(write.targets[0], ast.Attribute) and
            isinstance(read.value, ast.Attribute) and isinstance(write.targets[0].value, ast.Name) and
            isinstance(read.value.value, ast.Name) and
            (write.targets[0].value.id, write.targets[0].attr) == (read.value.value.id, read.value.attr)):
        return f'{read.value.value.id}.{read.value.attr}'
    return None


def trial_cases(failure, tests):
    chosen = [failure]
    seen = {case_key(failure["input"])}
    for passed, limit in ((False, 3), (True, 2)):
        included = 0
        for test in tests:
            identity = case_key(test["input"])
            if identity in seen or test["passed"] != passed:
                continue
            chosen.append(test)
            seen.add(identity)
            included += 1
            if included == limit:
                break
    return chosen


def accepted_edit(code, reference, failure, tests, problem, run_edit):
    """Validate a private, small reference-derived edit against both failing and passing cases."""
    deadline = perf_counter() + TRIAL_WINDOW_SECONDS
    examples = trial_cases(failure, tests)
    def verified(edits):
        if perf_counter() > deadline:
            return False
        changed_lines = code.splitlines()
        for edit in sorted(edits, key=lambda item: (item.start, item.end), reverse=True):
            changed_lines[edit.start:edit.end] = edit.replacement
        changed_code = "\n".join(changed_lines)
        try:
            ast.parse(changed_code)
        except SyntaxError:
            return False
        for example in examples:
            if perf_counter() > deadline:
                return False
            result = run_edit(changed_code, example["input"])
            if not result.get("ok") or result.get("method_error") or not accepted_result(
                result.get("return_value"), example["expected"], problem, example["input"], example["source"],
            ):
                return False
        return True

    supported = []
    for find_candidates in (structural_candidates, candidates):
        try:
            changes = list(islice(find_candidates(code, reference), MAX_TRIALS))
        except (tokenize.TokenError, SyntaxError, RecursionError):
            continue
        supported = [(edit,) for edit in changes if verified((edit,))]
        if not supported:
            pairs = [(first, second) for first, second in combinations(changes, 2)
                     if first.end <= second.start and 0 < second.start - first.start <= 5]
            supported = [pair for pair in pairs[:MAX_PAIRED_TRIALS] if verified(pair)]
        if supported:
            break
    if len(supported) != 1:
        return None
    edits = supported[0]
    first = edits[0]
    structure = [{'line': edit.line, 'label': edit.category} for edit in edits if edit.structural]
    attribute = overwritten_attribute(code, edits) if len(structure) == 2 else None
    return {
        "line": min(first.line, len(code.splitlines())), "kind": "reference_check", "checked_cases": len(examples),
        "related_lines": [edit.line for edit in edits[1:]],
        "structure": structure,
        "question": (f'第 {first.line} 行改写了 {attribute}。第 {edits[1].line} 行再次读取时，'
                     '还会读到原来的值吗？' if attribute else None),
        "reason": (
            f"{first.category}。在内部对照试验中，这处局部变化通过了 {len(examples)} 条核验用例。"
            if len(edits) == 1 else
            f"这两处可能共同影响结果。内部试验中的联动调整通过了 {len(examples)} 条核验用例。"
        ),
    }


def tracked_return(code, trace):
    """Use the entry function's observed return expression when no stronger check applies."""
    steps = trace.get("steps", [])
    entry_index = trace.get("entry_step")
    first_call = steps[entry_index] if entry_index is not None else None
    returned = next((step for step in reversed(steps)
                     if step["event"] == "return" and first_call
                     and step.get("frame_id") == first_call.get("frame_id")), None)
    if not returned:
        return None
    if not any(isinstance(node, ast.Return) and node.lineno == returned["line"]
               for node in ast.walk(ast.parse(code))):
        return None
    return {
        "line": returned["line"], "kind": "return_check",
        "reason": "这条返回语句参与产生了错误结果。可沿它读取的变量往前检查。",
    }
