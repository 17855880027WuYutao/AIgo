# -*- coding: utf-8 -*-
"""Sandboxed Python 3.9 execution tracer using sys.settrace for AlgoPulse."""

import ast
import copy
import inspect
import json
import math
import sys
import time
import tracemalloc
from contextlib import redirect_stderr, redirect_stdout
from typing import Any, Dict, List, Optional, Set, Tuple

from problems import PROBLEMS
from program_runtime import (
    AVAILABLE_IMPORTS, ProgramRuntime, StandardInputRequired, WorkspaceRestriction, parse_run_input,
)


MAX_TRACE_STEPS = 250
SCRIPT_DENSE_STEPS = 170
MAX_EXECUTION_STEPS = 120000
MAX_SCRIPT_EXECUTION_STEPS = 10_000_000
MAX_ORACLE_OUTPUT = 48000

BLOCKED_CALLS: Set[str] = {
    "eval", "exec", "__import__", "compile", "breakpoint", "quit",
    "globals", "locals", "vars",
}


class SecurityViolation(Exception):
    """Raised when user code attempts a disallowed operation."""


class StepLimitExceeded(Exception):
    """Raised when the execution budget is exhausted."""


class ListNode:
    """Standard singly-linked list node."""

    def __init__(self, val: Any = 0, next_node: Optional["ListNode"] = None) -> None:
        self.val = val
        self.next = next_node


class TreeNode:
    """Standard binary tree node."""

    def __init__(
        self,
        val: Any = 0,
        left: Optional["TreeNode"] = None,
        right: Optional["TreeNode"] = None,
    ) -> None:
        self.val = val
        self.left = left
        self.right = right


def build_linked_list(values: List[Any]) -> Optional[ListNode]:
    """Build a linked list from a Python list."""
    if not values:
        return None
    head = ListNode(values[0])
    curr = head
    for val in values[1:]:
        curr.next = ListNode(val)
        curr = curr.next
    return head


def linked_list_to_list(head: Optional[ListNode], max_nodes: int = 40) -> List[Any]:
    """Convert a linked list back to a Python list safely (cycle-guarded)."""
    result: List[Any] = []
    seen: Set[int] = set()
    curr = head
    while curr is not None and len(result) < max_nodes:
        obj_id = id(curr)
        if obj_id in seen:
            result.append("...CYCLE")
            break
        seen.add(obj_id)
        result.append(curr.val)
        curr = curr.next
    return result


def reverses_original_nodes(head: Optional[ListNode], original_nodes: List[ListNode]) -> bool:
    current = head
    for node in reversed(original_nodes):
        if current is not node:
            return False
        current = node.next
    return current is None


def build_binary_tree(values: List[Optional[Any]]) -> Optional[TreeNode]:
    """Build a binary tree from level-order list representation."""
    if not values or values[0] is None:
        return None
    root = TreeNode(values[0])
    queue: List[TreeNode] = [root]
    idx = 1
    while queue and idx < len(values):
        node = queue.pop(0)
        if idx < len(values) and values[idx] is not None:
            node.left = TreeNode(values[idx])
            queue.append(node.left)
        idx += 1
        if idx < len(values) and values[idx] is not None:
            node.right = TreeNode(values[idx])
            queue.append(node.right)
        idx += 1
    return root


def validate_code_safety(code: str) -> ast.Module:
    """Parse AST and reject dangerous imports, calls, or dunder escapes."""
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        raise exc

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in AVAILABLE_IMPORTS:
                    raise SecurityViolation(f"当前运行环境不支持导入 {alias.name}")
        elif isinstance(node, ast.ImportFrom):
            if node.level or node.module not in AVAILABLE_IMPORTS:
                raise SecurityViolation(f"当前运行环境不支持从 {node.module or '相对路径'} 导入")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in BLOCKED_CALLS:
                raise SecurityViolation(f"禁止调用危险内置函数: {node.func.id}")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__") and node.attr.endswith("__"):
                raise SecurityViolation(f"禁止访问内部魔术属性: {node.attr}")
    return tree


def serialize_linked_nodes(nodes_pool: List[ListNode]) -> List[Dict[str, Any]]:
    """Serialize all known ListNode instances into a graph structure."""
    id_map: Dict[int, str] = {}
    ordered: List[ListNode] = []
    seen: Set[int] = set()

    def register(node: Optional[ListNode]) -> None:
        curr = node
        steps = 0
        while curr is not None and isinstance(curr, ListNode) and steps < 30:
            oid = id(curr)
            if oid not in seen:
                seen.add(oid)
                id_map[oid] = f"n{len(ordered)}"
                ordered.append(curr)
            else:
                break
            curr = curr.next
            steps += 1

    for n in nodes_pool:
        register(n)

    serialized: List[Dict[str, Any]] = []
    for node in ordered:
        nxt_id: Optional[str] = None
        if node.next is not None and id(node.next) in id_map:
            nxt_id = id_map[id(node.next)]
        serialized.append({
            "id": id_map[id(node)],
            "val": node.val,
            "next_id": nxt_id,
        })
    return serialized


def serialize_binary_tree(root: Optional[TreeNode], active_node: Optional[TreeNode] = None) -> Optional[Dict[str, Any]]:
    """Serialize a TreeNode hierarchy into nested JSON."""
    seen: Set[int] = set()

    def walk(node: Optional[TreeNode], depth: int) -> Optional[Dict[str, Any]]:
        if node is None or depth > 12:
            return None
        oid = id(node)
        if oid in seen:
            return None
        seen.add(oid)
        return {
            "id": f"t{oid}",
            "val": node.val,
            "is_active": active_node is not None and oid == id(active_node),
            "left": walk(node.left, depth + 1),
            "right": walk(node.right, depth + 1),
        }

    return walk(root, 0)


def safe_serialize_value(val: Any, depth: int = 0) -> Any:
    """Safely convert Python runtime values into JSON-serializable structures."""
    if depth > 4:
        return repr(val)[:60]
    if isinstance(val, float) and not math.isfinite(val):
        return repr(val)
    if val is None or isinstance(val, (bool, int, float)):
        return val
    if isinstance(val, str):
        return val[:120]
    if isinstance(val, (list, tuple)):
        return [safe_serialize_value(x, depth + 1) for x in val[:40]]
    if isinstance(val, dict):
        out: Dict[str, Any] = {}
        for k, v in list(val.items())[:25]:
            out[str(k)] = safe_serialize_value(v, depth + 1)
        return out
    if isinstance(val, ListNode):
        return {"__type__": "ListNode", "val": val.val, "id": id(val)}
    if isinstance(val, TreeNode):
        return {"__type__": "TreeNode", "val": val.val, "id": id(val)}
    return repr(val)[:80]


def script_state(scope: Dict[str, Any]) -> Dict[str, Any]:
    """Keep snapshots of mutable data that survive calls in a top-level program."""
    entries = []
    for name, value in scope.items():
        if not name.startswith("_") and not name.isupper() and type(value) in (list, dict):
            entries.append((name, safe_serialize_value(value)))
            if len(entries) == 6:
                break
    return dict(entries)


def apply_input_bindings(function, args, kwargs, bindings):
    parameters = inspect.signature(function).parameters
    named_kinds = (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD,
                   inspect.Parameter.KEYWORD_ONLY)
    for name in bindings:
        if name not in parameters or parameters[name].kind not in named_kinds:
            raise TypeError(f"连线参数 {name} 已不存在，请重新连接。")

    positional = [parameter for parameter in parameters.values()
                  if parameter.kind in named_kinds[:2]]
    for index, parameter in enumerate(positional):
        if parameter.name not in bindings:
            continue
        value = bindings[parameter.name]
        if index < len(args):
            args[index] = value
            kwargs.pop(parameter.name, None)
        elif parameter.kind == inspect.Parameter.POSITIONAL_ONLY:
            for preceding in positional[len(args):index]:
                if preceding.default is inspect.Parameter.empty:
                    raise TypeError(f"请为位置参数 {preceding.name} 配置输入或连线。")
                args.append(preceding.default)
            args.append(value)
        else:
            kwargs[parameter.name] = value
    for parameter in parameters.values():
        if parameter.kind == inspect.Parameter.KEYWORD_ONLY and parameter.name in bindings:
            kwargs[parameter.name] = bindings[parameter.name]


def format_arg_summary(args_dict: Dict[str, Any]) -> str:
    """Format function call arguments concisely."""
    parts: List[str] = []
    for k, v in args_dict.items():
        if isinstance(v, ListNode):
            parts.append(f"{k}=Node({v.val})")
        elif isinstance(v, TreeNode):
            parts.append(f"{k}=Tree({v.val})")
        elif isinstance(v, list):
            parts.append(f"{k}={v[:6]}")
        else:
            parts.append(f"{k}={v}")
    return ", ".join(parts)


def build_step_explanation(
    event: str,
    line_no: int,
    source_line: str,
    locals_dict: Dict[str, Any],
    ret_val: Any = None,
) -> str:
    """Generate a concise Chinese narration for the current execution frame."""
    stripped = source_line.strip()
    if event == "call":
        return f"第 {line_no} 行：进入函数调用 `{stripped}`"
    if event == "return":
        return f"第 {line_no} 行：函数返回 `{safe_serialize_value(ret_val)}`"
    if event == "exception":
        return f"第 {line_no} 行：触发运行时异常 `{stripped}`"

    if stripped.startswith("while "):
        return f"第 {line_no} 行：检查循环条件 `{stripped}`"
    if stripped.startswith("for "):
        return f"第 {line_no} 行：检查是否继续迭代 `{stripped}`"
    if stripped.startswith("if ") or stripped.startswith("elif "):
        return f"第 {line_no} 行：判断分支 `{stripped}`"
    if stripped.startswith("return "):
        return f"第 {line_no} 行：准备返回 `{stripped}`"
    if "=" in stripped and not stripped.startswith("#"):
        return f"第 {line_no} 行：即将更新变量 `{stripped}`"
    return f"第 {line_no} 行：即将执行 `{stripped}`"


def prepare_problem_args(problem: Dict[str, Any], raw_input: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Build Python call kwargs and keep references to root ListNode/TreeNode."""
    kwargs: Dict[str, Any] = {}
    meta: Dict[str, Any] = {"list_nodes": [], "tree_root": None}
    vis = problem["visualizer"]

    for k, v in raw_input.items():
        if vis == "linked_list" and k == "head":
            head = build_linked_list(v if isinstance(v, list) else [])
            kwargs[k] = head
            # Collect all initial ListNodes so severed nodes stay visible
            curr = head
            while curr is not None:
                meta["list_nodes"].append(curr)
                curr = curr.next
        elif vis == "binary_tree" and k == "root":
            root = build_binary_tree(v if isinstance(v, list) else [])
            kwargs[k] = root
            meta["tree_root"] = root
        else:
            kwargs[k] = copy.deepcopy(v)
    return kwargs, meta


def trace_execution(
    code: str,
    problem_id: str,
    custom_input: Any = None,
    *,
    workspace: Optional[Dict[str, Any]] = None,
    collect_steps: bool = True,
    measure: str = "",
) -> Dict[str, Any]:
    """Execute user code under sys.settrace and return step-by-step trace."""
    t0 = time.perf_counter()
    if workspace is None and problem_id not in PROBLEMS:
        return {"ok": False, "error": f"未知题目 ID: {problem_id}", "steps": []}

    problem = workspace if workspace is not None else PROBLEMS[problem_id]
    raw_input = custom_input if custom_input is not None else problem["default_input"]

    try:
        validate_code_safety(code)
    except SyntaxError as exc:
        return {
            "ok": False,
            "error_type": "SYNTAX_ERROR",
            "error": f"语法错误 (第 {exc.lineno} 行): {exc.msg}",
            "error_line": exc.lineno,
            "steps": [],
            "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
        }
    except SecurityViolation as exc:
        return {
            "ok": False,
            "error_type": "SECURITY_VIOLATION",
            "error": str(exc),
            "steps": [],
            "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
        }

    try:
        config = parse_run_input(raw_input)
    except ValueError as exc:
        return {"ok": False, "error_type": "INPUT_ERROR", "error": str(exc), "steps": []}
    if workspace is None and (config.mode != "function" or not isinstance(config.args, dict)
                              or (isinstance(raw_input, dict) and "$run" in raw_input)):
        return {"ok": False, "error_type": "INPUT_ERROR", "error": "程序运行配置仅用于自定义程序。", "steps": []}

    runtime = ProgramRuntime(config)
    source_lines = code.splitlines()
    safe_builtins = {
        "len": len, "range": range, "min": min, "max": max, "abs": abs,
        "sum": sum, "sorted": sorted, "enumerate": enumerate, "zip": zip,
        "list": list, "dict": dict, "set": set, "tuple": tuple, "int": int,
        "float": float, "str": str, "bool": bool, "print": print,
        "isinstance": isinstance, "None": None, "True": True, "False": False,
        "any": any, "all": all, "round": round, "pow": pow, "reversed": reversed,
        "map": map, "filter": filter, "chr": chr, "ord": ord, "divmod": divmod,
        "ValueError": ValueError, "TypeError": TypeError, "KeyError": KeyError,
        "IndexError": IndexError, "ZeroDivisionError": ZeroDivisionError, "Exception": Exception,
        "ListNode": ListNode, "TreeNode": TreeNode,
        **runtime.extra_builtins(),
    }
    script_mode = config.mode == "script"
    sample_script = script_mode and problem["visualizer"] == "variables"
    step_limit = MAX_SCRIPT_EXECUTION_STEPS if script_mode else MAX_EXECUTION_STEPS
    env: Dict[str, Any] = {"__builtins__": safe_builtins, "__name__": "__main__" if script_mode else "algopulse_user"}
    func_name = problem.get("function_name")
    method_policy = problem.get("method_policy")
    if isinstance(config.args, list):
        args, kwargs = copy.deepcopy(config.args), {}
        meta = {"list_nodes": [], "tree_root": None}
    else:
        args = []
        kwargs, meta = prepare_problem_args(problem, config.args)

    steps: List[Dict[str, Any]] = []
    recursion_nodes: List[Dict[str, Any]] = []
    frame_node_map: Dict[int, str] = {}
    call_stack_names: List[str] = []
    infinite_loop = False
    runtime_error: Optional[str] = None
    error_line: Optional[int] = None
    last_exception: Optional[BaseException] = None
    last_exception_line: Optional[int] = None
    return_value: Any = None
    step_count = 0
    trace_event_count = 0
    error_type = None
    input_request = None
    last_line = None
    execution_limit_hit = False
    last_saved_line_count = 0
    last_saved_output = 0
    last_saved_event = 0
    called_functions = set()

    def tracer(frame: Any, event: str, arg: Any) -> Any:
        nonlocal last_exception, last_exception_line, step_count, trace_event_count, last_line, execution_limit_hit
        nonlocal last_saved_line_count, last_saved_output, last_saved_event

        if frame.f_code.co_filename != "<user_code>":
            return None
        last_line = frame.f_lineno
        if step_count >= step_limit:
            execution_limit_hit = True
            raise StepLimitExceeded(f"已到单次执行的 {step_limit:,} 步上限")
        step_count += 1
        if script_mode and event == "call" and not frame.f_code.co_name.startswith("<"):
            called_functions.add(frame.f_code.co_name)
        if event == "exception":
            _, traced_exception, _ = arg
            if traced_exception is not last_exception:
                last_exception = traced_exception
                last_exception_line = last_line
        if not script_mode and frame.f_code.co_name == "<module>":
            return tracer
        trace_event_count += 1
        capacity = MAX_TRACE_STEPS - int(sample_script)
        if not collect_steps or len(steps) >= capacity:
            return tracer
        if sample_script and len(steps) >= SCRIPT_DENSE_STEPS:
            new_input = runtime.lines_read != last_saved_line_count
            output_checkpoint = (runtime.stdout.revision != last_saved_output
                                 and trace_event_count - last_saved_event >= 14)
            if not (new_input or output_checkpoint or event == "exception"):
                return tracer

        line_no = last_line
        src_line = source_lines[line_no - 1] if 1 <= line_no <= len(source_lines) else ""
        func = frame.f_code.co_name

        # Maintain recursion node tree
        fid = id(frame)
        if event == "call" and (not sample_script or len(steps) < SCRIPT_DENSE_STEPS):
            parent_fid = id(frame.f_back) if frame.f_back else None
            parent_nid = frame_node_map.get(parent_fid) if parent_fid else None
            nid = f"r{len(recursion_nodes)}"
            frame_node_map[fid] = nid
            arg_summary = format_arg_summary(dict(frame.f_locals))
            recursion_nodes.append({
                "id": nid,
                "parent_id": parent_nid,
                "func": func,
                "args": arg_summary,
                "ret": None,
                "line": line_no,
                "status": "running",
            })
            call_stack_names.append(f"{func}({arg_summary})")
        elif event == "return" and (not sample_script or len(steps) < SCRIPT_DENSE_STEPS):
            nid = frame_node_map.get(fid)
            if nid:
                for rn in recursion_nodes:
                    if rn["id"] == nid:
                        rn["ret"] = safe_serialize_value(arg)
                        rn["status"] = "done"
                        break
            if call_stack_names:
                call_stack_names.pop()

        # Serialize locals cleanly
        serialized_locals: Dict[str, Any] = {}
        active_tree_node: Optional[TreeNode] = None
        dynamic_list_nodes: List[ListNode] = list(meta["list_nodes"])

        for lk, lv in frame.f_locals.items():
            if lk.startswith("__"):
                continue
            if isinstance(lv, ListNode):
                dynamic_list_nodes.append(lv)
            if isinstance(lv, TreeNode) and lk in ("root", "node", "curr"):
                active_tree_node = lv
            serialized_locals[lk] = safe_serialize_value(lv)

        # Build pointer map for linked list
        linked_graph: Optional[Dict[str, Any]] = None
        if problem["visualizer"] == "linked_list":
            nodes_json = serialize_linked_nodes(dynamic_list_nodes)
            node_id_by_obj: Dict[int, str] = {}
            # Re-match by object id using same traversal order
            seen_ids: Set[int] = set()
            ordered_objs: List[ListNode] = []
            for n in dynamic_list_nodes:
                curr = n
                c_steps = 0
                while curr is not None and isinstance(curr, ListNode) and c_steps < 30:
                    oid = id(curr)
                    if oid not in seen_ids:
                        seen_ids.add(oid)
                        node_id_by_obj[oid] = f"n{len(ordered_objs)}"
                        ordered_objs.append(curr)
                    else:
                        break
                    curr = curr.next
                    c_steps += 1
            pointers: Dict[str, Optional[str]] = {}
            for lk, lv in frame.f_locals.items():
                if lk in ("head", "prev", "curr", "nxt", "next_node", "slow", "fast", "p", "q"):
                    if lv is None:
                        pointers[lk] = None
                    elif isinstance(lv, ListNode):
                        pointers[lk] = node_id_by_obj.get(id(lv))
            linked_graph = {"nodes": nodes_json, "pointers": pointers}

        tree_snapshot: Optional[Dict[str, Any]] = None
        if problem["visualizer"] == "binary_tree" and meta["tree_root"] is not None:
            tree_snapshot = serialize_binary_tree(meta["tree_root"], active_tree_node)

        sample_fields = {}
        actual_stack = list(call_stack_names)
        if sample_script:
            actual_stack = []
            active_frame = frame
            while active_frame and active_frame.f_code.co_filename == "<user_code>" and len(actual_stack) < 12:
                actual_stack.append(active_frame.f_code.co_name)
                active_frame = active_frame.f_back
            actual_stack.reverse()
            sample_fields = {
                "state": script_state(frame.f_globals),
                "input_count": runtime.lines_read,
            }
            if runtime.lines_read != last_saved_line_count:
                sample_fields["last_input"] = runtime.last_input[:120]
        last_saved_line_count = runtime.lines_read
        last_saved_output = runtime.stdout.revision
        last_saved_event = trace_event_count
        steps.append({
            **sample_fields,
            "step": len(steps),
            "line": line_no,
            "event": event,
            "func": func,
            "frame_id": frame_node_map.get(fid),
            "locals": serialized_locals,
            "call_stack": actual_stack,
            "linked_list": linked_graph,
            "binary_tree": tree_snapshot,
            "recursion_tree": copy.deepcopy(recursion_nodes) if problem["visualizer"] == "recursion_tree" else None,
            "stdout": runtime.stdout.transcript()[-2400:] if not runtime.stdout.closed else "",
            "explanation": build_step_explanation(event, line_no, src_line, frame.f_locals, arg if event == "return" else None),
        })
        return tracer

    raw_ret = None
    entry_step = None
    method_error = None
    elapsed_ms = None
    peak_bytes = None

    def record_sort_call(frame, event, function):
        nonlocal method_error
        if method_error or event != "c_call" or frame.f_code.co_filename != "<user_code>":
            return
        if function is sorted:
            name = "sorted()"
        elif getattr(function, "__name__", None) == "sort" and isinstance(getattr(function, "__self__", None), list):
            name = "list.sort()"
        else:
            return
        method_error = f"第 {frame.f_lineno} 行调用了 {name}。这道题要求自己实现冒泡排序。"

    try:
        compiled = compile(code, "<user_code>", "exec")
        with redirect_stdout(runtime.stdout), redirect_stderr(runtime.stderr):
            sys.settrace(tracer)
            if measure == "memory":
                tracemalloc.start()
            timer_start = time.perf_counter_ns() if measure == "time" else None
            try:
                exec(compiled, env)
                if not script_mode:
                    function = env.get(func_name)
                    if not callable(function):
                        error_type = "MISSING_FUNCTION"
                        runtime_error = f"未找到入口函数 {func_name}，请保留函数签名。"
                    else:
                        if config.bindings:
                            apply_input_bindings(function, args, kwargs, copy.deepcopy(config.bindings))
                        entry_step = len(steps)
                        if method_policy == "no_builtin_sort":
                            previous_profiler = sys.getprofile()
                            sys.setprofile(record_sort_call)
                            try:
                                raw_ret = function(*args, **kwargs)
                            finally:
                                sys.setprofile(previous_profiler)
                        else:
                            raw_ret = function(*args, **kwargs)
            finally:
                if timer_start is not None:
                    elapsed_ms = (time.perf_counter_ns() - timer_start) / 1_000_000
                if measure == "memory":
                    peak_bytes = tracemalloc.get_traced_memory()[1]
                    tracemalloc.stop()
                sys.settrace(None)
    except StepLimitExceeded as exc:
        infinite_loop = True
        runtime_error = str(exc)
        error_line = last_line
    except StandardInputRequired as exc:
        error_type = "INPUT_REQUIRED"
        input_request = {"prompt": exc.prompt}
        runtime_error = f"程序正在等待输入：{exc.prompt}" if exc.prompt else "程序正在等待下一行标准输入。"
        error_line = last_exception_line if exc is last_exception else last_line
    except WorkspaceRestriction as exc:
        error_type = "SECURITY_VIOLATION"
        runtime_error = str(exc)
        error_line = last_exception_line
    except SystemExit as exc:
        if not script_mode or exc.code not in (None, 0):
            detail = runtime.stderr.getvalue().strip() if not runtime.stderr.closed else ""
            runtime_error = f"程序提前结束：{exc.code}" + (f"（{detail}）" if detail else "")
            error_line = last_exception_line
    except Exception as exc:
        runtime_error = f"{type(exc).__name__}: {exc}"
        error_line = last_exception_line if exc is last_exception else last_line

    if execution_limit_hit and not infinite_loop:
        infinite_loop = True
        runtime_error = f"已到单次执行的 {step_limit:,} 步上限"
        error_line = last_line

    stdout = runtime.stdout.getvalue() if not runtime.stdout.closed else ""
    display_stdout = runtime.stdout.transcript() if sample_script and collect_steps and not runtime.stdout.closed else stdout
    if runtime_error is None:
        try:
            if problem["visualizer"] == "linked_list":
                if method_policy == "reverse_original_nodes" and not reverses_original_nodes(raw_ret, meta["list_nodes"]):
                    method_error = "返回的链表需要按相反顺序连接原有节点，并以空指针结尾。检查是否新建了节点，或只修改了节点值。"
                raw_ret = linked_list_to_list(raw_ret, max_nodes=len(config.args["head"]) + 1)
            if config.capture:
                captured = {"stdout": stdout, "files": runtime.written}
                if not script_mode:
                    captured["return_value"] = raw_ret
                raw_ret = captured
            # Compare the complete result, not the abbreviated values displayed in the trace.
            serialized = json.dumps(raw_ret, allow_nan=False, ensure_ascii=False)
            if len(serialized) > MAX_ORACLE_OUTPUT:
                raise ValueError("结果过长，请缩小输入或减少输出。")
            return_value = json.loads(serialized)
        except (AttributeError, TypeError, ValueError, RecursionError) as exc:
            runtime_error = "无法比较返回值：" + str(exc)

    truncated = collect_steps and trace_event_count > len(steps)
    if truncated and sample_script:
        # Include the result even if the bulk of a long script ran after the dense trace window.
        final_fields = {
            "step": len(steps), "line": last_line or 0, "event": "return",
            "func": "<module>", "locals": {}, "state": script_state(env),
            "input_count": runtime.lines_read, "call_stack": [],
            "linked_list": None, "binary_tree": None, "recursion_tree": None,
            "stdout": display_stdout[-2400:], "explanation": "程序结束，显示最后的输出与数据。",
        }
        if runtime_error:
            final_fields["explanation"] = "本次运行结束，显示停止时的输出与数据。"
        steps.append(final_fields)
    elif truncated:
        steps[-1]["explanation"] += f"。动画仅记录前 {MAX_TRACE_STEPS} 帧，完整结果见诊断。"

    return {
        "ok": runtime_error is None,
        "problem_id": problem_id,
        "visualizer": problem["visualizer"],
        "input": raw_input,
        "return_value": return_value,
        "steps": steps,
        "entry_step": entry_step if entry_step is not None and entry_step < len(steps) else None,
        "called_functions": sorted(called_functions),
        "total_steps": trace_event_count,
        "trace_truncated": truncated,
        "infinite_loop": infinite_loop,
        "error_type": error_type or ("RUNTIME_ERROR" if runtime_error else None),
        "error": runtime_error,
        "method_error": method_error,
        "execution_ms": elapsed_ms,
        "peak_python_bytes": peak_bytes,
        "error_line": error_line,
        "input_request": input_request,
        "stdout": stdout,
        "display_stdout": display_stdout if display_stdout != stdout else None,
        "stderr": runtime.stderr.getvalue() if not runtime.stderr.closed else "",
        "files": runtime.written,
        "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
    }


if __name__ == "__main__":
    payload = json.loads(sys.stdin.read() or "{}")
    res = trace_execution(
        code=payload.get("code", ""),
        problem_id=payload.get("problem_id", "binary_search"),
        custom_input=payload.get("custom_input"),
    )
    print(json.dumps(res, ensure_ascii=False))
