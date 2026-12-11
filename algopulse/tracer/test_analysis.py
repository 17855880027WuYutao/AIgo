"""Regression coverage for the behavior shared by built-in and custom workspaces."""
import unittest
from unittest.mock import patch

from ast_analyzer import analyze_submission
from performance_report import measure_submission
from problems import PROBLEMS
from test_cases import case_key


class AnalysisTests(unittest.TestCase):
    def test_unfinished_function_in_script_mode_reports_unreached_body(self):
        code = 'def reverse_linked_list(head):\n    prev = None\n    curr = head\n    while curr is not None:\n        nxt\n'
        script = analyze_submission(code, 'custom', {'$run': {'mode': 'script'}})
        diagnosis = script['report']['diagnosis']
        self.assertEqual(diagnosis['diagnosis_title'], '函数没有被调用')
        self.assertEqual(diagnosis['uncalled_functions'], ['reverse_linked_list'])
        self.assertEqual(diagnosis['sample_problem_id'], 'reverse_linked_list')
        self.assertEqual(diagnosis['advisories'][0]['line'], 5)
        self.assertIn('nxt', diagnosis['advisories'][0]['message'])
        actual = analyze_submission(code, 'custom', {'head': [1, 2]})
        self.assertFalse(actual['trace']['ok'])
        self.assertEqual(actual['trace']['error_line'], 5)
        self.assertIn('NameError', actual['trace']['error'])

    def test_custom_workspace_can_run_registered_linked_list_sample(self):
        problem = PROBLEMS['reverse_linked_list']
        code = problem['reference_code']
        script_input = {'$run': {'mode': 'script', 'stdin': 'old configuration\n'}}
        result = analyze_submission(code, 'custom', script_input, sample_problem_id=problem['id'])
        self.assertEqual(result['report']['problem_id'], problem['id'])
        self.assertEqual(result['trace']['visualizer'], 'linked_list')
        self.assertEqual(result['trace']['return_value'], [5, 4, 3, 2, 1])
        self.assertTrue(result['report']['all_passed'])

        renamed = code.replace('reverse_linked_list(', 'reversed_list(', 1)
        result = analyze_submission(renamed, 'custom', script_input, sample_problem_id=problem['id'])
        self.assertEqual(result['report']['problem_id'], 'custom')
        self.assertIsNone(result['report']['diagnosis']['sample_problem_id'])

    def test_called_functions_and_none_returns_remain_unverified_without_expectation(self):
        code = 'def visit():\n    value = 2\n\nvisit()\n'
        script = analyze_submission(code, 'custom', {'$run': {'mode': 'script'}})
        diagnosis = script['report']['diagnosis']
        self.assertEqual(diagnosis['bug_type'], 'OBSERVED')
        self.assertEqual(diagnosis['uncalled_functions'], [])
        self.assertIn('未验证', diagnosis['diagnosis_title'])
        observed = analyze_submission('def solve():\n    pass\n', 'custom', [])
        self.assertEqual(observed['report']['diagnosis']['diagnosis_title'], '函数返回了 None（未验证）')
        tested = analyze_submission('def solve():\n    return None\n', 'custom', [], [{'input': [], 'expected': None}])
        self.assertEqual(tested['report']['diagnosis']['bug_type'], 'PASSED')

    def test_builtin_references_pass_generated_cases(self):
        for identifier, problem in PROBLEMS.items():
            with self.subTest(problem=identifier):
                report = analyze_submission(problem["reference_code"], identifier)["report"]
                self.assertTrue(report["all_passed"])
                self.assertIn("generated", {test["source"] for test in report["test_results"]})

    def test_linked_list_must_reverse_original_nodes(self):
        replacement = """def reverse_linked_list(head):
    result = None
    while head is not None:
        node = ListNode(head.val)
        node.next = result
        result = node
        head = head.next
    return result
"""
        report = analyze_submission(replacement, 'reverse_linked_list')['report']
        failure = report['minimal_counterexample']
        self.assertEqual(report['diagnosis']['bug_type'], 'WRONG_METHOD')
        self.assertEqual(failure['actual'], failure['expected'])
        self.assertIn('原有节点', failure['method_error'])

        duplicate_input = {'head': [7, 7]}
        report = analyze_submission('def reverse_linked_list(head):\n    return head', 'reverse_linked_list',
                                    duplicate_input)['report']
        duplicate_case = next(case for case in report['test_results'] if case['input'] == duplicate_input)
        self.assertEqual(duplicate_case['actual'], duplicate_case['expected'])
        self.assertFalse(duplicate_case['passed'])

    def test_bubble_sort_detects_builtin_calls_without_restricting_other_workspaces(self):
        for body in ('    return sorted(nums)', '    rearrange = nums.sort\n    rearrange()\n    return nums',
                     '    list.sort(nums)\n    return nums'):
            with self.subTest(body=body):
                code = 'def bubble_sort(nums):\n' + body
                report = analyze_submission(code, 'bubble_sort')['report']
                failure = report['minimal_counterexample']
                self.assertEqual(report['diagnosis']['bug_type'], 'WRONG_METHOD')
                self.assertEqual(failure['actual'], failure['expected'])
                self.assertIn('冒泡排序', failure['method_error'])

        code = 'def bubble_sort(nums):\n    return sorted(nums)'
        tests = [{'input': {'nums': [2, 1]}, 'expected': [1, 2]}]
        self.assertTrue(analyze_submission(code, 'custom', {'nums': [2, 1]}, tests)['report']['all_passed'])
        code = 'def helper(nums):\n    return sorted(nums)\n\n' + PROBLEMS['bubble_sort']['reference_code']
        self.assertTrue(analyze_submission(code, 'bubble_sort')['report']['all_passed'])

    def test_custom_function_without_expected_value_is_observation(self):
        response = analyze_submission("def solve(x, /):\n    return x + 2", "custom", [5])
        self.assertEqual(response["trace"]["return_value"], 7)
        self.assertEqual(response["report"]["diagnosis"]["bug_type"], "OBSERVED")
        self.assertFalse(response["report"]["all_passed"])

    def test_user_cases_compare_complete_json_and_boolean_types(self):
        cases = [{"input": [60], "expected": list(range(60))}]
        report = analyze_submission("def sequence(n):\n    return list(range(n))", "custom", [60], cases)["report"]
        self.assertTrue(report["all_passed"])
        cases = [{"input": [], "expected": 1}]
        report = analyze_submission("def solve():\n    return True", "custom", [], cases)["report"]
        self.assertEqual(report["passed_count"], 0)

    def test_performance_samples_measure_runtime_and_python_allocations(self):
        report = measure_submission({
            "code": "def solve(n):\n    return list(range(n))",
            "problem_id": "custom",
            "entry_point": "solve",
            "inputs": [{"n": 3}, {"n": 1000}, {"n": 1000}],
        })
        self.assertEqual(report["requested"], 2)
        self.assertIsNone(report["reference"])
        small, large = report["samples"]
        self.assertGreater(small["time_ms"], 0)
        self.assertGreater(large["python_bytes"], small["python_bytes"])
        self.assertFalse(analyze_submission("def solve(n):\n    return n", "custom", {"n": 3})["trace"]["execution_ms"])

    def test_user_reference_generates_and_verifies_a_reduced_failure(self):
        candidate = "def normalize(text):\n    return text.lower()"
        oracle = "def normalize(text):\n    return text.strip().lower()"
        response = analyze_submission(candidate, "custom", {"text": "Hello"}, reference_code=oracle)
        failure = response["report"]["minimal_counterexample"]
        self.assertEqual(failure["source"], "reduced")
        self.assertEqual(failure["input"], {"text": " "})
        self.assertEqual(failure["expected"], "")
        self.assertEqual(failure["actual"], " ")
        self.assertEqual(response["report"]["diagnosis"]["evidence"]["line"], 2)

    def test_runtime_diagnostic_uses_real_line(self):
        result = analyze_submission("def solve(x):\n    return 10 / x", "custom", [0])
        self.assertEqual(result["report"]["diagnosis"]["suspect_line"], 2)
        self.assertIn("ZeroDivisionError", result["trace"]["error"])


    def test_script_uses_stdin_csv_pathlib_and_returns_output_files(self):
        code = r"""
import csv
import sys
from collections import Counter
from pathlib import Path

if __name__ == "__main__":
    count = min(int(input()), int(sys.stdin.readline()))
    with open(file="input.csv", encoding="utf-8", newline="") as source:
        counts = Counter(row["name"] for row in csv.DictReader(source))
    best = counts.most_common(count)
    with (Path("report") / "output.csv").open("w", newline="") as output:
        csv.writer(output, lineterminator="\n").writerows(best)
    print(sum(total for _, total in best))
"""
        input_value = {"$run": {"mode": "script", "stdin": "2\n3\n", "files": {"input.csv": "name\nA\nB\nA\n"}}}
        expected = {"stdout": "3\n", "files": {"report/output.csv": "A,2\nB,1\n"}}
        result = analyze_submission(code, "custom", input_value, [{"input": input_value, "expected": expected}])
        self.assertTrue(result["report"]["all_passed"])
        self.assertEqual(result["trace"]["return_value"], expected)
        self.assertIsNone(result["entry_point"])
        self.assertTrue(any(step["func"] == "<module>" for step in result["trace"]["steps"]))

    def test_file_workspace_is_created_fresh_for_each_case(self):
        code = (
            'def solve(label):\n'
            '    with open("data.txt", "a+") as handle:\n'
            '        handle.write(label)\n'
            '        handle.seek(0)\n'
            '        return handle.read()\n'
        )
        initial = {"$run": {"args": ["-1"], "files": {"data.txt": "base"}}}
        other = {"$run": {"args": ["-2"], "files": {"data.txt": "base"}}}
        result = analyze_submission(
            code, "custom", initial, [
                {"input": initial, "expected": "base-1"},
                {"input": other, "expected": "base-2"},
            ],
        )
        self.assertTrue(result["report"]["all_passed"])
        self.assertEqual(result["trace"]["files"], {"data.txt": "base-1"})

    def test_file_outside_run_workspace_is_rejected(self):
        result = analyze_submission('open("../outside.txt", "w")', "custom", {"$run": {"mode": "script"}})
        self.assertFalse(result["trace"]["ok"])
        self.assertEqual(result["trace"]["error_type"], "SECURITY_VIOLATION")
        self.assertEqual(result["trace"]["files"], {})

    def test_reference_program_compares_stdout_for_the_same_stdin(self):
        selected = {"$run": {"mode": "script", "stdin": "4\n"}}
        result = analyze_submission('print(int(input()) * 3)', "custom", selected,
                                    reference_code='print(int(input()) * 2)')
        self.assertEqual(result["report"]["minimal_counterexample"]["expected"]["stdout"], "8\n")
        self.assertEqual(result["trace"]["stdout"], "12\n")
        self.assertEqual(result["report"]["diagnosis"]["diagnosis_title"], "脚本输出与用例不符")
        self.assertIn("第 1 行", result["report"]["diagnosis"]["diagnosis_summary"])

    def test_passing_result_survives_trace_recording_limit(self):
        code = 'def total(n):\n    result = 0\n    for i in range(n):\n        result += i\n    return result'
        result = analyze_submission(code, "custom", [300], [{"input": [300], "expected": 44850}])
        self.assertTrue(result["report"]["all_passed"])
        self.assertEqual(result["trace"]["return_value"], 44850)
        self.assertTrue(result["trace"]["trace_truncated"])
        self.assertEqual(len(result["trace"]["steps"]), 250)

    def test_infinite_top_level_loop_stops_at_execution_limit(self):
        with patch("py_tracer.MAX_SCRIPT_EXECUTION_STEPS", 500):
            result = analyze_submission("while True:\n    pass", "custom", {"$run": {"mode": "script"}})
        self.assertEqual(result["report"]["diagnosis"]["bug_type"], "STEP_LIMIT")
        self.assertIn(result["trace"]["error_line"], (1, 2))


    def test_automatic_main_guard_still_allows_explicit_function_entry(self):
        code = (
            'def answer(x):\n'
            '    return x + 1\n'
            'if "__main__" == __name__:\n'
            '    print(answer(5))\n'
        )
        script = analyze_submission(code, "custom", {"values": [2, 3, 5]})
        self.assertEqual(script["trace"]["stdout"], "6\n")
        self.assertIsNone(script["entry_point"])
        function = analyze_submission(code, "custom", {"x": 7}, entry_point="answer")
        self.assertEqual(function["trace"]["return_value"], 8)

    def test_automatic_script_does_not_call_main_twice(self):
        code = 'def main():\n    print("开课")\nmain()\n'
        result = analyze_submission(code, "custom", {})
        self.assertIsNone(result["entry_point"])
        self.assertEqual(result["trace"]["stdout"], "开课\n")

        interactive = 'def normalize(name): return name.strip()\ndef main():\n    print(normalize(input("姓名：")))\nmain()\n'
        first = analyze_submission(interactive, "custom", {})
        self.assertEqual(first["trace"]["input"]["$run"]["mode"], "script")
        self.assertEqual(first["trace"]["input_request"]["prompt"], "姓名：")
        continued = analyze_submission(interactive, "custom", {"$run": {"mode": "script", "stdin": "小王\n"}})
        self.assertTrue(continued["trace"]["ok"])
        self.assertEqual(continued["trace"]["stdout"], "姓名：小王\n")

    def test_explicit_entry_uses_python_identifier_normalization(self):
        code = 'def K(x): return x + 1\n'
        explicit = analyze_submission(code, "custom", {"x": 3}, entry_point="K")
        self.assertEqual(explicit["entry_point"], "K")
        self.assertEqual(explicit["trace"]["return_value"], 4)
        measurement = measure_submission({"problem_id": "custom", "code": code, "inputs": [{"x": 3}], "entry_point": "K"})
        self.assertEqual(len(measurement["samples"]), 1)

    def test_cli_arguments_and_terminal_redraw(self):
        code = r'''
import argparse
import os
import random
import shutil
import sys
import time

parser = argparse.ArgumentParser(formatter_class=argparse.ArgumentDefaultsHelpFormatter)
parser.add_argument("--count", type=int)
args = parser.parse_args()
started = time.perf_counter()
for frame in range(args.count):
    sys.stdout.write("\033[H\033[32m" + str(frame) * 5000 + "\033[0m")
    time.sleep(0.02)
print(shutil.get_terminal_size().columns, os.name, random.Random(7).randrange(5))
print(time.perf_counter() - started >= 0.1)
'''
        config = {"$run": {"mode": "script", "argv": ["--count", "5"]}}
        result = analyze_submission(code, "custom", config)
        self.assertTrue(result["trace"]["ok"])
        self.assertEqual(result["trace"]["stdout"], "4" * 5000 + "80 posix 2\nTrue\n")
        self.assertNotIn("\033", result["trace"]["stdout"])

    def test_argparse_reports_invalid_arguments(self):
        code = 'import argparse\np = argparse.ArgumentParser()\np.add_argument("--size", type=int)\np.parse_args()'
        result = analyze_submission(code, "custom", {"$run": {"mode": "script", "argv": ["--size", "none"]}})
        self.assertFalse(result["trace"]["ok"])
        self.assertIn("invalid int value", result["trace"]["error"])


    def test_missing_stdin_reports_the_program_prompt(self):
        code = 'if __name__ == "__main__":\n    choice = input("请选择操作：")\n    print(choice)'
        result = analyze_submission(code, "custom", {})
        self.assertEqual(result["trace"]["error_line"], 2)
        self.assertEqual(result["trace"]["input_request"]["prompt"], "请选择操作：")
        self.assertEqual(result["report"]["diagnosis"]["bug_type"], "INPUT_REQUIRED")
        self.assertEqual(result["trace"]["input"]["$run"]["mode"], "script")

    def test_custom_top_level_guessing_game_runs_and_replays_input(self):
        code = (
            'import random\n'
            'answer = random.randint(1, 100)\n'
            'count = 0\n'
            'while True:\n'
            '    guess = int(input("请输入猜测："))\n'
            '    count += 1\n'
            '    if guess == answer:\n'
            '        print(f"猜对了，共 {count} 次")\n'
            '        break\n'
            '    print("继续猜")\n'
        )
        first = analyze_submission(code, "custom", {})
        self.assertEqual(first["trace"]["error_type"], "INPUT_REQUIRED")
        self.assertEqual(first["trace"]["input_request"]["prompt"], "请输入猜测：")
        options = first["trace"]["input"]["$run"]
        second = analyze_submission(code, "custom", {"$run": {**options, "stdin": "1\n"}})
        self.assertEqual(second["trace"]["error_type"], "INPUT_REQUIRED")
        self.assertIn("继续猜", second["trace"]["stdout"])
        done = analyze_submission(code, "custom", {"$run": {**options, "stdin": "1\n50\n"}})
        self.assertTrue(done["trace"]["ok"])
        self.assertIn("猜对了，共 2 次", done["trace"]["stdout"])

    def test_partial_stdin_reports_the_next_unanswered_prompt(self):
        code = 'print(input("姓名："))\nprint(input("学号："))'
        result = analyze_submission(code, "custom", {"$run": {"mode": "script", "stdin": "学生甲\n"}})
        self.assertEqual(result["trace"]["input_request"]["prompt"], "学号：")
        self.assertIn("学生甲", result["trace"]["stdout"])
        self.assertEqual(result["report"]["diagnosis"]["diagnosis_title"], "等待标准输入")

    def test_helper_and_top_level_input_loop_run_as_script(self):
        code = (
            'def 是回文(句子):\n'
            '    干净 = "".join(ch.lower() for ch in 句子 if ch.isalnum())\n'
            '    return 干净 == 干净[::-1]\n'
            'while True:\n'
            '    句子 = input("输入一句话（直接回车退出）：").strip()\n'
            '    if not 句子:\n'
            '        break\n'
            '    print(是回文(句子))\n'
        )
        initial = analyze_submission(code, "custom", {})
        self.assertIsNone(initial["entry_point"])
        self.assertEqual(initial["trace"]["input"]["$run"]["mode"], "script")
        self.assertEqual(initial["trace"]["input_request"]["prompt"], "输入一句话（直接回车退出）：")
        with_two_lines = analyze_submission(code, "custom", {"$run": {"mode": "script", "stdin": "123321\nhello\n"}})
        self.assertEqual(with_two_lines["trace"]["error_type"], "INPUT_REQUIRED")
        self.assertIn("True\n", with_two_lines["trace"]["stdout"])
        self.assertIn("False\n", with_two_lines["trace"]["stdout"])
        finished = analyze_submission(code, "custom", {"$run": {"mode": "script", "stdin": "123321\nhello\n\n"}})
        self.assertTrue(finished["trace"]["ok"])
        self.assertIsNone(finished["trace"]["input_request"])

    def test_input_inside_a_function_does_not_change_its_entry_mode(self):
        code = 'def solve(n=2):\n    return n + int(input("补一个数："))\n'
        initial = analyze_submission(code, "custom", {})
        self.assertEqual(initial["entry_point"], "solve")
        self.assertEqual(initial["trace"]["input_request"]["prompt"], "补一个数：")
        finished = analyze_submission(code, "custom", {"$run": {"args": {"n": 4}, "stdin": "6\n"}})
        self.assertEqual(finished["trace"]["return_value"], 10)

    def test_program_can_handle_eof_itself(self):
        code = 'try:\n    input()\nexcept EOFError:\n    print("结束")'
        result = analyze_submission(code, "custom", {"$run": {"mode": "script"}})
        self.assertTrue(result["trace"]["ok"])
        self.assertEqual(result["trace"]["stdout"], "结束\n")


    def test_script_trace_tracks_records_and_input_without_polluting_stdout(self):
        code = (
            'students = []\n'
            'name = input("姓名：")\n'
            'for i in range(300):\n'
            '    pass\n'
            'students.append({"name": name, "score": 95})\n'
            'print("录入成功")\n'
        )
        result = analyze_submission(code, "custom", {"$run": {"mode": "script", "stdin": "张三\n"}})
        trace = result["trace"]
        self.assertTrue(trace["ok"])
        self.assertTrue(trace["trace_truncated"])
        self.assertLessEqual(len(trace["steps"]), 250)
        self.assertTrue(any(frame.get("last_input") == "张三" for frame in trace["steps"]))
        self.assertEqual(trace["steps"][-1]["state"]["students"], [{"name": "张三", "score": 95}])
        self.assertEqual(trace["stdout"], "姓名：录入成功\n")
        self.assertEqual(trace["display_stdout"], "姓名：张三\n录入成功\n")


    def test_tree_separates_divergence_from_checked_return_line(self):
        problem = PROBLEMS["max_depth_tree"]
        code = problem["reference_code"].replace(" + 1", "", 1)
        diagnosis = analyze_submission(code, problem["id"])["report"]["diagnosis"]
        self.assertEqual(diagnosis["evidence"]["line"], 2)
        self.assertEqual(diagnosis["root_cause"]["line"], 6)
        self.assertEqual(diagnosis["root_cause"]["kind"], "reference_check")

    def test_linked_list_joint_check_locates_the_pointer_change(self):
        problem = PROBLEMS["reverse_linked_list"]
        diagnosis = analyze_submission(problem["buggy_preset_code"], problem["id"])["report"]["diagnosis"]
        self.assertEqual(diagnosis["root_cause"]["line"], 5)
        self.assertIn(7, diagnosis["root_cause"]["related_lines"])
        self.assertGreater(diagnosis["root_cause"]["checked_cases"], 1)
        self.assertEqual([5, 7], [item["line"] for item in diagnosis["root_cause"]["structure"]])
        self.assertIn("curr.next", diagnosis["root_cause"]["question"])

    def test_ast_distinguishes_a_moved_assignment_from_an_extra_one(self):
        problem = PROBLEMS["reverse_linked_list"]
        code = problem["reference_code"].replace(
            "        nxt = curr.next\n        curr.next = prev",
            "        curr.next = prev\n        nxt = curr.next",
        )
        cause = analyze_submission(code, problem["id"])["report"]["diagnosis"]["root_cause"]
        self.assertEqual([5, 6], [item["line"] for item in cause["structure"]])

    def test_practice_reruns_the_exact_previous_counterexample(self):
        problem = PROBLEMS["reverse_linked_list"]
        original = analyze_submission(problem["buggy_preset_code"], problem["id"])["report"]
        failed = original["minimal_counterexample"]["input"]
        for code, passed in ((problem["buggy_preset_code"], False), (problem["reference_code"], True)):
            report = analyze_submission(code, problem["id"], {"head": [20, 30, 40]}, review_input=failed)["report"]
            self.assertEqual(failed, report["review_case"]["input"])
            self.assertEqual(passed, report["review_case"]["passed"])
            self.assertEqual(1, sum(test["input"] == failed for test in report["test_results"]))

    def test_practice_evidence_ignores_formatting_and_matches_the_same_grading_contract(self):
        problem = PROBLEMS['reverse_linked_list']
        original = analyze_submission(problem['buggy_preset_code'], problem['id'])['report']
        reformatted = analyze_submission('# draft note\n' + problem['buggy_preset_code'], problem['id'])['report']
        failure = original['minimal_counterexample']
        repaired = analyze_submission(problem['reference_code'], problem['id'], review_input=failure['input'])['report']
        self.assertEqual(original['structure_id'], reformatted['structure_id'])
        self.assertNotEqual(original['structure_id'], repaired['structure_id'])
        self.assertEqual(failure['case_id'], repaired['review_case']['case_id'])
        self.assertTrue(repaired['review_case']['passed'])
        self.assertTrue({item['case_id'] for item in original['test_results'] if item['passed']}
                        <= {item['case_id'] for item in repaired['test_results'] if item['passed']})
        custom = {'a': 1, 'b': 2}
        code = 'def combine(a, b):\n    return a + b'
        prior = analyze_submission(code, 'custom', custom, [{'input': custom, 'expected': 3}])['report']
        next_spec = analyze_submission(code, 'custom', custom, [{'input': custom, 'expected': 5}])['report']
        self.assertNotEqual(prior['test_results'][0]['case_id'], next_spec['test_results'][0]['case_id'])

    def test_unthemed_program_explains_failed_result_from_executed_statements(self):
        code = """def invoice(records):
    amount = 0
    for record in records:
        if record['enabled']:
            amount += record['quantity'] * 3
        else:
            amount = -700
    return amount
"""
        inputs = {"records": [{"enabled": True, "quantity": 2}]}
        analyzed = analyze_submission(code, "custom", inputs, [{"input": inputs, "expected": 4}])
        diagnosis = analyzed["report"]["diagnosis"]
        self.assertEqual(diagnosis["root_cause"]["kind"], "return_check")
        clues = diagnosis["execution_influences"]
        self.assertEqual([5, 4, 3, 2], [item["line"] for item in clues])
        self.assertEqual(5, analyzed["failure_trace"]["steps"][clues[0]["step"]]["line"])

    def test_nested_arguments_and_different_custom_solution_can_produce_a_transfer(self):
        reference = "def volume(orders):\n    return sum(order['n'] for order in orders if order['n'] > 0)\n"
        code = "def volume(orders):\n    total = 0\n    for order in orders:\n        total += max(order['n'], 0)\n    return total\n"
        inputs = {"orders": [{"n": 9}, {"n": 6}, {"n": 3}]}
        report = analyze_submission(code, "custom", inputs, reference_code=reference)["report"]
        self.assertTrue(report["all_passed"])
        self.assertTrue(any(test["input"]["orders"] and test["input"]["orders"][0]["n"] == 0
                            for test in report["test_results"]))
        variant = report["transfer"]["input"]
        self.assertNotIn(case_key(variant), {case_key(test["input"]) for test in report["test_results"]})
        checked = analyze_submission(code, "custom", variant, reference_code=reference)["report"]
        self.assertTrue(next(test for test in checked["test_results"] if test["input"] == variant)["passed"])

    def test_generic_explanation_ignores_module_initialization_calls(self):
        code = "def base():\n    value = 4\n    return value\n\nbase()\n\ndef answer(x):\n    double = x * 3\n    return double\n"
        report = analyze_submission(code, "custom", {"x": 2}, [{"input": {"x": 2}, "expected": 4}],
                                    entry_point="answer")["report"]
        diagnosis = report["diagnosis"]
        self.assertEqual(diagnosis["root_cause"]["line"], 9)
        self.assertEqual([8], [point["line"] for point in diagnosis["execution_influences"]])

    def test_transfer_uses_an_unseen_case_and_returns_no_answer_in_advance(self):
        for identifier, problem in PROBLEMS.items():
            with self.subTest(problem=identifier):
                code = problem["reference_code"]
                report = analyze_submission(code, identifier)["report"]
                exercise = report["transfer"]
                self.assertEqual(set(exercise), {"input", "question"})
                key = case_key(exercise["input"])
                self.assertNotIn(key, {case_key(case["input"]) for case in report["test_results"]})
                followup = analyze_submission(code, identifier, previous_transfer_inputs=[exercise['input']])['report']['transfer']
                self.assertIsNotNone(followup)
                self.assertNotEqual(case_key(followup['input']), key)
                next_result = analyze_submission(code, identifier, exercise["input"])
                test = next(case for case in next_result["report"]["test_results"] if case_key(case["input"]) == key)
                self.assertTrue(test["passed"])


if __name__ == "__main__":
    unittest.main()
