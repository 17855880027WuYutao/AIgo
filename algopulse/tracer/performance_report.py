"""Measure bounded samples using the same restrictions as normal execution."""
import json
import statistics
import sys

from ast_analyzer import get_entry
from problems import PROBLEMS
from program_runtime import parse_run_input
from py_tracer import SecurityViolation, trace_execution, validate_code_safety
from test_cases import case_key, validate_case_input

REFERENCE = {
    "binary_search": ["O(log n)", "O(1)", "每轮将查找范围减半。"],
    "bubble_sort": ["O(n²)", "O(n)", "当前参考解法先复制数组，再做相邻交换。"],
    "two_sum_sorted": ["O(n)", "O(1)", "两侧指针各自只向中间移动。"],
    "reverse_linked_list": ["O(n)", "O(1)", "逐个改写原节点的 next。"],
    "climb_stairs": ["O(φⁿ)", "O(n)", "参考解法直接递归，φ ≈ 1.618。"],
    "max_depth_tree": ["O(n)", "O(h)", "每个节点访问一次，h 是树高。"],
}


def sample_size(problem_id, value):
    if problem_id == "climb_stairs":
        return value["n"]
    if problem_id == "max_depth_tree":
        return sum(node is not None for node in value["root"])
    if problem_id in ("binary_search", "bubble_sort", "two_sum_sorted"):
        return len(value["nums"])
    if problem_id == "reverse_linked_list":
        return len(value["head"])
    return None


def measure_submission(payload):
    code = payload.get("code")
    identity = payload.get("problem_id")
    inputs = payload.get("inputs")
    if not isinstance(code, str) or len(code) > 18000:
        raise ValueError("请输入 Python 代码，长度不超过 18,000 字符。")
    if not isinstance(identity, str) or (identity not in PROBLEMS and identity != "custom"):
        raise ValueError("没有找到要测量的题目。")
    if not isinstance(inputs, list) or not 1 <= len(inputs) <= 7:
        raise ValueError("每次可测量 1 到 7 组输入。")
    entry = payload.get("entry_point", "")
    if not isinstance(entry, str):
        raise ValueError("入口函数名须为文本。")
    tree = validate_code_safety(code)
    problem = PROBLEMS.get(identity)
    seen = set()
    rows = []
    for index, candidate in enumerate(inputs, 1):
        validate_case_input(candidate, problem)
        key = case_key(candidate)
        if key in seen:
            continue
        seen.add(key)
        workspace = None
        if not problem:
            script = parse_run_input(candidate).mode == "script"
            workspace = {"visualizer": "variables", "function_name": None if script else get_entry(tree, entry)}
        timings = []
        for _ in range(3):
            result = trace_execution(code, identity, candidate, workspace=workspace, collect_steps=False, measure="time")
            if not result.get("ok"):
                break
            timings.append(result["execution_ms"])
        if len(timings) < 3:
            continue
        memory = trace_execution(code, identity, candidate, workspace=workspace, collect_steps=False, measure="memory")
        if memory.get("ok"):
            rows.append({"index": index, "size": sample_size(identity, candidate),
                         "time_ms": statistics.median(timings), "python_bytes": memory["peak_python_bytes"]})
    if rows and all(row["size"] is not None for row in rows):
        rows.sort(key=lambda row: row["size"])
    return {"ok": True, "samples": rows, "requested": len(seen), "reference": REFERENCE.get(identity)}


if __name__ == "__main__":
    try:
        print(json.dumps(measure_submission(json.loads(sys.stdin.read() or "{}")), ensure_ascii=False))
    except (ValueError, SyntaxError, SecurityViolation) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
