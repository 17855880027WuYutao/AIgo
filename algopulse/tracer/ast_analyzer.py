# -*- coding: utf-8 -*-
"""Diagnose Python functions from validated tests and observed execution paths."""
import ast
import hashlib
import json
import sys
import time
import unicodedata
from itertools import zip_longest

from execution_influences import execution_influences
from fault_localization import accepted_edit, tracked_return
from learning_transfer import select_custom_transfer, select_transfer
from problems import PROBLEMS
from program_runtime import parse_run_input
from py_tracer import MAX_TRACE_STEPS, SecurityViolation, trace_execution, validate_code_safety
from test_cases import (
    MAX_CASES, accepted_result, case_key, generated_inputs, input_size,
    parse_user_cases, shrink_inputs, validate_case_input,
)

MAX_GENERATED_CASES = 14
MAX_SHRINK_TRIALS = 12


def matches_sample(function, problem):
    return (isinstance(function, ast.FunctionDef) and function.name == problem['function_name']
            and not function.args.posonlyargs and not function.args.kwonlyargs
            and not function.args.vararg and not function.args.kwarg
            and {arg.arg for arg in function.args.args} == set(problem['default_input']))


def get_entry(tree, requested):
    functions = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]
    if requested:
        normalized = unicodedata.normalize("NFKC", requested)
        if normalized not in functions:
            raise ValueError(f"找不到顶层函数 {requested}，请检查入口名。")
        return normalized
    if len(functions) == 1:
        return functions[0]
    if "solve" in functions:
        return "solve"
    if functions:
        raise ValueError("代码里有多个函数，请在输入与用例中填写入口函数名。")
    raise ValueError("请先用 def 定义一个顶层 Python 函数。")


def has_main_guard(tree):
    for node in tree.body:
        if not isinstance(node, ast.If) or not isinstance(node.test, ast.Compare):
            continue
        comparison = node.test
        if len(comparison.ops) != 1 or not isinstance(comparison.ops[0], ast.Eq):
            continue
        operands = (comparison.left, comparison.comparators[0])
        if (any(isinstance(value, ast.Name) and value.id == "__name__" for value in operands)
                and any(isinstance(value, ast.Constant) and value.value == "__main__" for value in operands)):
            return True
    return False


def has_module_entry(tree, functions):
    entry_calls = {"input"} | (functions if len(functions) == 1 else functions & {"main", "solve"})
    pending = list(tree.body)
    while pending:
        node = pending.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        # A module-level call already enters the program, so the runner should not call it again.
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in entry_calls:
            return True
        pending.extend(ast.iter_child_nodes(node))
    return False


def result_for(case, run, problem):
    actual = run.get("return_value")
    output_matches = bool(run["ok"]) and accepted_result(
        actual, case["expected"], problem, case["input"], case["source"],
    )
    grading = 'user' if case['source'] == 'user' else (problem or {}).get('result_policy', 'exact')
    contract = [case['input'], case['expected'], grading]
    if problem and problem.get('method_policy'):
        contract.append(problem['method_policy'])
    identity = case_key(contract)
    method_error = run.get("method_error") if output_matches else None
    return {
        **case, "case_id": hashlib.sha256(identity.encode()).hexdigest(),
        "actual": actual, "passed": output_matches and not method_error, "error": run.get("error"),
        "method_error": method_error,
        "error_line": run.get("error_line"), "infinite_loop": run.get("infinite_loop", False),
        "steps_count": run.get("total_steps", 0),
    }


def excerpt(value):
    encoded = json.dumps(value, ensure_ascii=False, allow_nan=False)
    return encoded if len(encoded) <= 115 else encoded[:112] + "…"


def evidence_at(code, trace, comparison=None):
    steps = trace.get("steps", [])
    lines = code.splitlines()
    conditional = {
        node.lineno: node.test for node in ast.walk(ast.parse(code))
        if isinstance(node, (ast.If, ast.While, ast.IfExp))
    }
    branch_steps = [step for step in steps if step["event"] == "line"]
    other_steps = [step for step in (comparison or {}).get("steps", []) if step["event"] == "line"]
    point = None
    compared = None
    if trace.get("error_line"):
        point = next((s for s in reversed(steps) if s["line"] == trace["error_line"]), None)
    else:
        for i in range(1, min(len(branch_steps), len(other_steps))):
            previous, other = branch_steps[i - 1], other_steps[i - 1]
            if previous["line"] != other["line"]:
                break
            if branch_steps[i]["line"] != other_steps[i]["line"]:
                if previous["line"] in conditional:
                    point, compared = previous, other
                break
        if point is None:
            point = next((s for s in reversed(branch_steps) if s["line"] in conditional), None)
        if point is None:
            point = next((s for s in reversed(steps) if s["event"] == "return"), None)
    if not point:
        return None
    line = point["line"]
    source = lines[line - 1].strip()[:180] if 1 <= line <= len(lines) else ""
    names = {node.id for node in ast.walk(conditional[line]) if isinstance(node, ast.Name)} if line in conditional else set()
    variables = point["locals"]
    selected = {key: value for key, value in variables.items() if key in names}
    selected = dict(list((selected or variables).items())[:4])
    changed = ({key: compared["locals"][key] for key in selected if key in compared["locals"]
                and selected[key] != compared["locals"][key]} if compared else {})
    return {
        "line": line, "step": point["step"], "source": source, "variables": selected,
        "comparison": changed,
    }


def diagnose_from_evidence(code, trace, tests, failure, comparison, cause=None, tree=None):
    options = trace.get('input')
    options = (options.get('$run') or {}) if isinstance(options, dict) else {}
    script = options.get('mode') == 'script'
    entries = [node.name for node in (tree.body if tree else [])
               if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]
    idle_functions = entries if (script and entries and trace['ok'] and
                                 not any(name in trace.get('called_functions', ()) for name in entries) and
                                 not (trace.get('display_stdout') or trace.get('stdout') or trace.get('stderr') or trace.get('files'))) else []
    samples = [problem['id'] for problem in PROBLEMS.values()
               if idle_functions and any(matches_sample(node, problem) for node in tree.body)]
    advisories = []
    if tree:
        placeholders = sorted((node for node in ast.walk(tree) if isinstance(node, ast.Expr)
                               and isinstance(node.value, ast.Name)), key=lambda node: node.lineno)
        for node in placeholders[:3]:
            name = node.value.id
            advisories.append({"line": node.lineno, "message": f"{name} 是单独的变量名，取到的值没有被使用。检查这行是否还没写完。"})
    if not trace["ok"]:
        limit = trace.get("infinite_loop")
        error_type = trace.get("error_type", "RUNTIME_ERROR")
        title = "执行达到步数上限" if limit else "执行遇到问题"
        summary = trace.get("error") or "本次运行被中止。"
        kind = "STEP_LIMIT" if limit else error_type
        if cause is None and trace.get("error_line") and error_type == "RUNTIME_ERROR" and not limit:
            cause = {
                "line": trace["error_line"], "kind": "runtime_exception",
                "reason": "程序在这行触发了异常。可以结合该行的输入和变量继续追查。",
            }
        if error_type == "SYNTAX_ERROR":
            title = "Python 语法有误"
        elif error_type == "INPUT_REQUIRED":
            title = "等待标准输入"
        evidence = evidence_at(code, trace) if trace.get("steps") else None
        if error_type == "INPUT_REQUIRED":
            first = "在「输入与用例」填写程序要读取的内容，再运行。每次 input() 读取一行。"
        else:
            first = (f"回放第 {evidence['line']} 行，检查当时的参数和变量。"
                     if evidence else "先处理上面的错误，再运行一次。")
    elif failure and failure.get("method_error"):
        title = "输出正确，但实现不符合题意"
        summary = failure["method_error"]
        kind = "WRONG_METHOD"
        cause = None
        evidence = None
        first = "想一想，你能在动画里看到题目要求的操作吗？"
    elif failure:
        title = "返回值与用例不符"
        summary = f"下方失败用例的期望是 {excerpt(failure['expected'])}，实际得到 {excerpt(failure['actual'])}。"
        runtime_input = trace.get('input')
        if isinstance(runtime_input, dict) and (runtime_input.get('$run') or {}).get('mode') == 'script':
            title = '脚本输出与用例不符'
            expected, actual = failure['expected'], failure['actual']
            if isinstance(expected, dict) and isinstance(actual, dict):
                wanted, written = expected.get('stdout'), actual.get('stdout')
                if isinstance(wanted, str) and isinstance(written, str) and wanted != written:
                    mismatch = next(((index, a, b) for index, (a, b) in enumerate(zip_longest(
                        wanted.splitlines(keepends=True), written.splitlines(keepends=True)), 1) if a != b), None)
                    if mismatch:
                        index, a, b = mismatch
                        summary = f'控制台输出第 {index} 行开始不同。预期 {excerpt(a) if a is not None else "无"}，实际 {excerpt(b) if b is not None else "无"}。'
                elif isinstance(expected.get('files'), dict) and isinstance(actual.get('files'), dict):
                    names = sorted(name for name in expected['files'].keys() | actual['files'].keys()
                                   if expected['files'].get(name) != actual['files'].get(name))
                    if names:
                        summary = '生成的文件有差异：' + '、'.join(names[:4])
        kind = "WRONG_RESULT"
        evidence = evidence_at(code, trace, comparison)
        if cause is None:
            cause = tracked_return(code, trace)
        first = ("先预测在这组输入下，程序应该在哪一步改变状态。"
                 if evidence else "先用最小的可复现输入手算一遍期望结果。")
    else:
        title = "已通过本次测试" if tests else "已得到返回值"
        summary = (f"通过 {len(tests)} 条用例，结果覆盖本次给定输入。"
                   if tests else "当前输入运行成功。添加带期望值的用例即可验证正确性。")
        kind = "PASSED" if tests else "OBSERVED"
        evidence = None
        first = "再试一组边界输入，先写下你预期的返回值。"
        if not tests and idle_functions:
            title = '函数没有被调用'
            summary = '当前按脚本运行，函数体没有执行。请切到函数运行并填参数，或在脚本里调用函数。'
            first = '你想用什么参数调用这个函数？先让函数体执行一次，再检查里面的语句。'
        elif not tests and script:
            title = '脚本已执行（未验证）'
            summary = '已记录本次脚本运行。添加带期望输出的用例后，可以验证结果。'
            if not (trace.get('stdout') or trace.get('stderr') or trace.get('files')):
                summary = '本次没有产生输出或文件。可查看执行轨迹，或加入期望输出的用例。'
        elif not tests:
            value = trace.get('return_value')
            if options.get('capture') and isinstance(value, dict):
                value = value.get('return_value')
            title = '函数返回了 None（未验证）' if value is None else '函数已执行（未验证）'
            summary = ('如果这个函数应该返回计算结果，请检查对应分支是否写了 return。' if value is None
                       else '下面是本次返回值。添加带期望值的用例后，可以验证结果。')
    detail = f"第 {evidence['line']} 行执行前，{excerpt(evidence['variables'])}。" if evidence else first
    if evidence and evidence["comparison"]:
        detail += f"对照的通过用例在这里是 {excerpt(evidence['comparison'])}。"
    return {
        "bug_type": kind, "diagnosis_title": title, "diagnosis_summary": summary,
        "suspect_line": cause["line"] if cause else trace.get("error_line") or (advisories[0]['line'] if advisories else None),
        "advisories": advisories,
        "uncalled_functions": idle_functions,
        "sample_problem_id": samples[0] if len(samples) == 1 else None,
        "root_cause": cause,
        "execution_influences": execution_influences(code, trace) if failure or not trace['ok'] else [],
        "confidence": 1.0 if kind in ("PASSED", "OBSERVED", "SYNTAX_ERROR") else 0.0,
        "evidence": evidence,
        "hints": {
            "level_1": first,
            "level_2": detail,
            "level_3": "用回放对照你预期的变量变化，找到第一次偏离的位置。" if evidence else first,
        },
    }


def analyze_submission(code, problem_id, input_value=None, user_cases=None, entry_point="", reference_code="", review_input=None,
                       sample_problem_id=None, previous_transfer_inputs=None):
    started = time.perf_counter()
    problem = PROBLEMS.get(problem_id)
    if problem is None and problem_id != "custom":
        raise ValueError("没有找到这道题。")
    if not isinstance(code, str) or len(code) > 18000:
        raise ValueError("请输入 Python 代码，长度不超过 18,000 字符。")
    if not isinstance(entry_point, str):
        raise ValueError("入口函数名须为文本。")
    if input_value is None:
        input_value = problem["default_input"] if problem else {}
    validate_case_input(input_value, problem)
    if review_input is not None and problem:
        validate_case_input(review_input, problem)
    else:
        review_input = None
    notes = []
    structure_id = None
    tree = None
    custom_cases = parse_user_cases([] if user_cases is None else user_cases, problem)
    script_mode = problem is None and parse_run_input(input_value).mode == "script"
    if not problem and any(
        (parse_run_input(case["input"]).mode == "script") != script_mode for case in custom_cases
    ):
        raise ValueError("运行参数与同批测试用例须使用同一种模式（function 或 script）。")

    def report(trace, tests, failure=None, failure_trace=None, comparison=None, cause=None, review_case=None, transfer=None):
        focused_trace = failure_trace or trace
        diagnostic = diagnose_from_evidence(code, focused_trace, tests, failure, comparison, cause, tree)
        run_notes = notes.copy()
        if focused_trace.get("error_type") == "INPUT_REQUIRED":
            if failure and failure["source"] == "user":
                run_notes.append("这条附加测试用例的输入已读完，请补齐它的标准输入。")
            elif problem:
                run_notes.append("题库测试通过函数参数传入数据。练习需要 input() 的完整程序时，请在自定义画布中运行。")
        if trace.get("trace_truncated") or (failure_trace and failure_trace.get("trace_truncated")):
            if script_mode:
                run_notes.append("长脚本的动画保留开头、部分输入输出节点和最后状态。程序输出与测试按实际执行结果显示。")
            else:
                run_notes.append(f"动画最多保留前 {MAX_TRACE_STEPS} 帧。测试按执行结束时的结果判定。")
        passed = sum(t["passed"] for t in tests)
        return {
            "ok": True, "problem_id": problem_id, "passed_count": passed,
            "total_count": len(tests), "all_passed": bool(tests) and passed == len(tests),
            "test_results": tests, "minimal_counterexample": failure, "diagnosis": diagnostic, "notes": run_notes,
            "review_case": review_case,
            "structure_id": structure_id,
            "transfer": transfer,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }

    try:
        tree = validate_code_safety(code)
    except (SyntaxError, SecurityViolation) as exc:
        trace = {
            "ok": False, "steps": [],
            "error_type": "SYNTAX_ERROR" if isinstance(exc, SyntaxError) else "SECURITY_VIOLATION",
            "error": exc.msg if isinstance(exc, SyntaxError) else str(exc),
            "error_line": getattr(exc, "lineno", None),
        }
        return {"ok": True, "trace": trace, "report": report(trace, [])}

    sample = PROBLEMS.get(sample_problem_id) if not problem and isinstance(sample_problem_id, str) else None
    if sample and any(matches_sample(node, sample) for node in tree.body):
        return analyze_submission(code, sample['id'], review_input=review_input, previous_transfer_inputs=previous_transfer_inputs)

    structure_id = hashlib.sha256(ast.dump(tree).encode()).hexdigest()
    if problem:
        entry_name = problem["function_name"]
    else:
        explicit_config = isinstance(input_value, dict) and "$run" in input_value
        if not explicit_config and not entry_point.strip() and not custom_cases:
            main_guard = has_main_guard(tree)
            functions = {node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))}
            standalone = input_value == {} and bool(tree.body) and (not functions or has_module_entry(tree, functions))
            if main_guard or standalone:
                script_mode = True
                input_value = {"$run": {"mode": "script"}}
                notes.append("已识别 __main__ 入口，按脚本默认参数运行。" if main_guard else "已按 Python 脚本运行。")
        entry_name = None if script_mode else get_entry(tree, entry_point.strip())
    workspace = None if problem else {"function_name": entry_name, "visualizer": "variables"}
    if problem:
        reference_code = problem["reference_code"]
    elif reference_code:
        if not isinstance(reference_code, str) or len(reference_code) > 18000:
            raise ValueError("参考实现须为 Python 代码，长度不超过 18,000 字符。")
        try:
            validate_code_safety(reference_code)
            if not script_mode:
                get_entry(ast.parse(reference_code), entry_name)
        except (SyntaxError, SecurityViolation, ValueError) as exc:
            raise ValueError("参考实现无法使用：" + str(exc)) from exc

    def execute(value, reference=False, detailed=False):
        return trace_execution(
            reference_code if reference else code, problem_id, value,
            workspace=workspace, collect_steps=detailed,
        )

    trace = execute(input_value, detailed=True)
    if trace.get("error_type") in ("MISSING_FUNCTION", "RUNTIME_ERROR") and not trace["steps"]:
        return {"ok": True, "trace": trace, "report": report(trace, []), "entry_point": entry_name}

    cases = [{"input": t["input"], "expected": t["expected"], "source": "builtin"}
             for t in problem["test_cases"]] if problem else []
    cases.extend(custom_cases)
    selected_key = case_key(input_value)
    oracle_cache = {}
    def reference_case(value, source="generated"):
        key = case_key(value)
        if key not in oracle_cache:
            oracle_cache[key] = execute(value, reference=True)
        oracle = oracle_cache[key]
        if oracle["ok"]:
            return {"input": value, "expected": oracle["return_value"], "source": source}

    review = None
    if review_input is not None:
        review_key = case_key(review_input)
        review = next((case for case in cases if case["source"] == "builtin"
                       and case_key(case["input"]) == review_key), None)
        if review is None:
            review = reference_case(review_input, "reduced")
            if review:
                cases.insert(0, review)

    if reference_code:
        known = {case_key(case["input"]) for case in cases}
        generated = 0
        for candidate in generated_inputs(problem, input_value):
            if case_key(candidate) in known:
                continue
            found = reference_case(candidate)
            if found:
                cases.append(found)
                known.add(case_key(candidate))
                generated += 1
            if generated >= MAX_GENERATED_CASES or len(cases) >= MAX_CASES:
                break
        if not problem and oracle_cache and not any(item["ok"] for item in oracle_cache.values()):
            notes.append("参考实现在候选输入上未得到返回值，请检查参考实现的参数和代码。")

    observed = {selected_key: trace}
    tests = []
    reviewed = None
    for case in cases:
        key = case_key(case["input"])
        if key not in observed:
            observed[key] = execute(case["input"])
        tests.append(result_for(case, observed[key], problem))
        if case is review:
            reviewed = tests[-1]

    failure = min((t for t in tests if not t["passed"]), key=lambda t: input_size(t["input"]), default=None)
    if failure and reference_code and failure["source"] != "user":
        for candidate in list(shrink_inputs(problem, failure["input"]))[:MAX_SHRINK_TRIALS]:
            case = reference_case(candidate, "reduced")
            if case:
                reduced = result_for(case, execute(candidate), problem)
                if not reduced["passed"] and input_size(candidate) < input_size(failure["input"]):
                    failure = reduced

    failure_trace = None
    comparison = None
    cause = None
    if failure:
        failure_trace = trace if case_key(failure["input"]) == selected_key else execute(failure["input"], detailed=True)
        passing = min((test for test in tests if test["passed"]),
                      key=lambda t: abs(input_size(t["input"]) - input_size(failure["input"])), default=None)
        if failure_trace["ok"] and passing:
            comparison = trace if case_key(passing["input"]) == selected_key else execute(passing["input"], detailed=True)
        if reference_code and not script_mode and not failure.get("method_error"):
            cause = accepted_edit(
                code, reference_code, failure, tests, problem,
                lambda candidate, value: trace_execution(
                    candidate, problem_id, value, workspace=workspace, collect_steps=False,
                ),
            )

    transfer = None
    if trace['ok'] and not failure and not script_mode:
        previous = {case_key(value) for value in previous_transfer_inputs[:8] if isinstance(value, (dict, list))} \
            if isinstance(previous_transfer_inputs, list) else set()
        if problem:
            transfer = select_transfer(problem, tests, input_value, previous)
        elif reference_code:
            transfer = select_custom_transfer(tests, input_value, reference_case, previous)

    return {
        "ok": True, "trace": trace, "failure_trace": failure_trace,
        "entry_point": entry_name, "report": report(trace, tests, failure, failure_trace, comparison, cause, reviewed, transfer),
    }


def diagnose_submission(code, problem_id):
    """Preserve the existing benchmark and /diagnose entry point."""
    try:
        response = analyze_submission(code, problem_id)
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}
    return response["report"]


if __name__ == "__main__":
    payload = json.loads(sys.stdin.read() or "{}")
    if payload.get("analyze"):
        try:
            result = analyze_submission(payload.get("code", ""), payload.get("problem_id", "custom"),
                                        payload.get("input"), payload.get("tests"), payload.get("entry_point", ""),
                                        payload.get("reference_code", ""), payload.get("review_input"), payload.get("sample_problem_id"),
                                        payload.get("previous_transfer_inputs"))
        except (ValueError, RecursionError) as exc:
            result = {"ok": False, "error": str(exc)}
    else:
        result = diagnose_submission(payload.get("code", ""), payload.get("problem_id", "binary_search"))
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))
