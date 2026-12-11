# -*- coding: utf-8 -*-
"""Automated 30-case benchmark for AlgoPulse (Python 3.9 compatible)."""

import json
import os
import sys
import time
from typing import Any, Dict, List

TRACER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "tracer"))
sys.path.insert(0, TRACER_DIR)

from ast_analyzer import diagnose_submission
from py_tracer import trace_execution


BENCHMARK_CASES: List[Dict[str, Any]] = [
    # 1. binary_search (5 variants)
    {
        "problem_id": "binary_search",
        "variant": "strict_lt_loop",
        "expected_line": 3,
        "code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid + 1\n"
            "        else:\n"
            "            right = mid - 1\n"
            "    return -1\n"
        ),
    },
    {
        "problem_id": "binary_search",
        "variant": "right_not_minus_one",
        "expected_line": 3,
        "code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid + 1\n"
            "        else:\n"
            "            right = mid\n"
            "    return -1\n"
        ),
    },
    {
        "problem_id": "binary_search",
        "variant": "wrong_left_update_no_plus1",
        "expected_line": 8,
        "code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left <= right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid\n"
            "        else:\n"
            "            right = mid - 1\n"
            "    return -1\n"
        ),
    },
    {
        "problem_id": "binary_search",
        "variant": "wrong_right_update_no_minus1",
        "expected_line": 10,
        "code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left <= right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid + 1\n"
            "        else:\n"
            "            right = mid\n"
            "    return -1\n"
        ),
    },
    {
        "problem_id": "binary_search",
        "variant": "init_right_len_no_minus1",
        "expected_line": 5,
        "code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums)\n"
            "    while left <= right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid + 1\n"
            "        else:\n"
            "            right = mid - 1\n"
            "    return -1\n"
        ),
    },
    # 2. bubble_sort (5 variants)
    {
        "problem_id": "bubble_sort",
        "variant": "inner_range_n_minus_i",
        "expected_line": 6,
        "code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, n - i):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
    },
    {
        "problem_id": "bubble_sort",
        "variant": "inner_range_n",
        "expected_line": 6,
        "code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(n):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
    },
    {
        "problem_id": "bubble_sort",
        "variant": "reversed_comparator",
        "expected_line": 8,
        "code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, n - i - 1):\n"
            "            if arr[j] < arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
    },
    {
        "problem_id": "bubble_sort",
        "variant": "missing_last_pair",
        "expected_line": 8,
        "code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, max(0, n - i - 2)):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
    },
    {
        "problem_id": "bubble_sort",
        "variant": "overwrite_without_swap",
        "expected_line": 8,
        "code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, n - i - 1):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j] = arr[j + 1]\n"
            "    return arr\n"
        ),
    },
    # 3. two_sum_sorted (5 variants)
    {
        "problem_id": "two_sum_sorted",
        "variant": "wrong_pointer_direction",
        "expected_line": 5,
        "code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [left, right]\n"
            "        elif total < target:\n"
            "            right -= 1\n"
            "        else:\n"
            "            left += 1\n"
            "    return []\n"
        ),
    },
    {
        "problem_id": "two_sum_sorted",
        "variant": "wrong_gt_direction",
        "expected_line": 10,
        "code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [left, right]\n"
            "        elif total < target:\n"
            "            left += 1\n"
            "        else:\n"
            "            left += 1\n"
            "    return []\n"
        ),
    },
    {
        "problem_id": "two_sum_sorted",
        "variant": "allow_same_element_le",
        "expected_line": 6,
        "code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left <= right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [left, right]\n"
            "        elif total < target:\n"
            "            left += 1\n"
            "        else:\n"
            "            right -= 1\n"
            "    return []\n"
        ),
    },
    {
        "problem_id": "two_sum_sorted",
        "variant": "infinite_loop_no_move",
        "expected_line": 3,
        "code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [left, right]\n"
            "    return []\n"
        ),
    },
    {
        "problem_id": "two_sum_sorted",
        "variant": "return_values_instead_of_indices",
        "expected_line": 6,
        "code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [nums[left], nums[right]]\n"
            "        elif total < target:\n"
            "            left += 1\n"
            "        else:\n"
            "            right -= 1\n"
            "    return []\n"
        ),
    },
    # 4. reverse_linked_list (5 variants)
    {
        "problem_id": "reverse_linked_list",
        "variant": "pointer_loss_no_nxt",
        "expected_line": 5,
        "code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "        curr = curr.next\n"
            "    return prev\n"
        ),
    },
    {
        "problem_id": "reverse_linked_list",
        "variant": "save_nxt_after_overwrite",
        "expected_line": 5,
        "code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        curr.next = prev\n"
            "        nxt = curr.next\n"
            "        prev = curr\n"
            "        curr = nxt\n"
            "    return prev\n"
        ),
    },
    {
        "problem_id": "reverse_linked_list",
        "variant": "return_curr_instead_of_prev",
        "expected_line": 9,
        "code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        nxt = curr.next\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "        curr = nxt\n"
            "    return curr\n"
        ),
    },
    {
        "problem_id": "reverse_linked_list",
        "variant": "stop_at_curr_next_miss_tail",
        "expected_line": 4,
        "code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None and curr.next is not None:\n"
            "        nxt = curr.next\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "        curr = nxt\n"
            "    return prev\n"
        ),
    },
    {
        "problem_id": "reverse_linked_list",
        "variant": "forget_move_curr",
        "expected_line": 4,
        "code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        nxt = curr.next\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "    return prev\n"
        ),
    },
    # 5. climb_stairs (5 variants)
    {
        "problem_id": "climb_stairs",
        "variant": "only_n_eq_1",
        "expected_line": 2,
        "code": (
            "def climb_stairs(n):\n"
            "    if n == 1:\n"
            "        return 1\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
    },
    {
        "problem_id": "climb_stairs",
        "variant": "only_n_eq_0",
        "expected_line": 2,
        "code": (
            "def climb_stairs(n):\n"
            "    if n == 0:\n"
            "        return 1\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
    },
    {
        "problem_id": "climb_stairs",
        "variant": "wrong_base_return_0",
        "expected_line": 4,
        "code": (
            "def climb_stairs(n):\n"
            "    if n <= 1:\n"
            "        return 0\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
    },
    {
        "problem_id": "climb_stairs",
        "variant": "wrong_step_minus_3",
        "expected_line": 4,
        "code": (
            "def climb_stairs(n):\n"
            "    if n <= 1:\n"
            "        return 1\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 3)\n"
        ),
    },
    {
        "problem_id": "climb_stairs",
        "variant": "no_base_case",
        "expected_line": 2,
        "code": (
            "def climb_stairs(n):\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
    },
    # 6. max_depth_tree (5 variants)
    {
        "problem_id": "max_depth_tree",
        "variant": "forget_plus_one",
        "expected_line": 6,
        "code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 0\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return max(left_d, right_d)\n"
        ),
    },
    {
        "problem_id": "max_depth_tree",
        "variant": "use_min_instead_of_max",
        "expected_line": 6,
        "code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 0\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return min(left_d, right_d) + 1\n"
        ),
    },
    {
        "problem_id": "max_depth_tree",
        "variant": "missing_none_guard",
        "expected_line": 2,
        "code": (
            "def max_depth_tree(root):\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return max(left_d, right_d) + 1\n"
        ),
    },
    {
        "problem_id": "max_depth_tree",
        "variant": "sum_instead_of_max",
        "expected_line": 6,
        "code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 0\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return left_d + right_d + 1\n"
        ),
    },
    {
        "problem_id": "max_depth_tree",
        "variant": "wrong_none_return_1",
        "expected_line": 6,
        "code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 1\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return max(left_d, right_d) + 1\n"
        ),
    },
]

MALICIOUS_SNIPPETS = [
    "import os\nos.system('ls')",
    "import subprocess\nsubprocess.run(['whoami'])",
    "open('/etc/passwd').read()",
    "eval('1+1')",
    "__import__('sys').exit(0)",
]


def main() -> None:
    total = len(BENCHMARK_CASES)
    top1_hits = 0
    near1_hits = 0
    ce_found = 0
    trace_latencies: List[float] = []
    diag_latencies: List[float] = []

    details: List[Dict[str, Any]] = []

    for idx, case in enumerate(BENCHMARK_CASES, start=1):
        pid = case["problem_id"]
        code = case["code"]
        exp_line = case["expected_line"]

        tr = trace_execution(code, pid)
        dg = diagnose_submission(code, pid)

        trace_latencies.append(float(tr.get("latency_ms", 0)))
        diag_latencies.append(float(dg.get("latency_ms", 0)))

        diag = dg.get("diagnosis", {})
        pred_line = diag.get("suspect_line")
        has_ce = dg.get("minimal_counterexample") is not None

        is_top1 = pred_line == exp_line
        is_near1 = pred_line is not None and abs(int(pred_line) - int(exp_line)) <= 1

        if is_top1:
            top1_hits += 1
        if is_near1:
            near1_hits += 1
        if has_ce:
            ce_found += 1

        details.append({
            "id": idx,
            "problem_id": pid,
            "variant": case["variant"],
            "expected_line": exp_line,
            "predicted_line": pred_line,
            "top1_hit": is_top1,
            "near1_hit": is_near1,
            "counterexample_found": has_ce,
            "bug_type": diag.get("bug_type"),
            "trace_ms": tr.get("latency_ms"),
            "diag_ms": dg.get("latency_ms"),
        })

    # Sandbox security test
    sandbox_blocked = 0
    for snip in MALICIOUS_SNIPPETS:
        res = trace_execution(snip, "binary_search")
        if not res.get("ok") and res.get("error_type") == "SECURITY_VIOLATION":
            sandbox_blocked += 1

    summary = {
        "total_cases": total,
        "top1_localization_accuracy_pct": round(top1_hits / total * 100, 1),
        "near1_localization_accuracy_pct": round(near1_hits / total * 100, 1),
        "minimal_counterexample_discovery_pct": round(ce_found / total * 100, 1),
        "avg_trace_latency_ms": round(sum(trace_latencies) / len(trace_latencies), 2),
        "avg_diagnose_latency_ms": round(sum(diag_latencies) / len(diag_latencies), 2),
        "sandbox_interception_rate_pct": round(sandbox_blocked / len(MALICIOUS_SNIPPETS) * 100, 1),
        "malicious_tested": len(MALICIOUS_SNIPPETS),
        "malicious_blocked": sandbox_blocked,
        "details": details,
    }

    out_path = os.path.join(os.path.dirname(__file__), "benchmark_results.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print("=== AlgoPulse 30-Case Benchmark Summary ===")
    print(f"Total Buggy Cases:                  {summary['total_cases']}")
    print(f"Bug-Line Localization (Top-1):      {summary['top1_localization_accuracy_pct']}% ({top1_hits}/{total})")
    print(f"Bug-Line Localization (±1 line):    {summary['near1_localization_accuracy_pct']}% ({near1_hits}/{total})")
    print(f"Minimal Counterexample Discovery:   {summary['minimal_counterexample_discovery_pct']}% ({ce_found}/{total})")
    print(f"Avg Execution Trace Latency:        {summary['avg_trace_latency_ms']} ms")
    print(f"Avg AST+Test Diagnosis Latency:     {summary['avg_diagnose_latency_ms']} ms")
    print(f"Sandbox Security Interception:      {summary['sandbox_interception_rate_pct']}% ({sandbox_blocked}/{len(MALICIOUS_SNIPPETS)})")
    print(f"Saved JSON report to: {out_path}")


if __name__ == "__main__":
    main()
