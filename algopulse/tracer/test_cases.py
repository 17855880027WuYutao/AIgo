"""Build reproducible cases from a problem's input constraints and a trusted oracle."""
import json
from itertools import islice, zip_longest

from program_runtime import parse_run_input

MAX_CASES = 36
MAX_USER_CASES = 12
DEFAULT_CASE_SIZE = 8000
PROGRAM_CASE_SIZE = 48000


def case_key(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


def input_size(value):
    if isinstance(value, dict):
        return sum(input_size(item) for item in value.values())
    if isinstance(value, list):
        return len(value) + sum(input_size(item) for item in value)
    if isinstance(value, (int, float)):
        return abs(value)
    return len(value) if isinstance(value, str) else 0


def validate_case_input(value, problem=None):
    if not isinstance(value, (dict, list)):
        raise ValueError("输入须为 JSON 对象（命名参数）或数组（位置参数）。")
    limit = PROGRAM_CASE_SIZE if isinstance(value, dict) and "$run" in value and not problem else DEFAULT_CASE_SIZE
    if len(case_key(value)) > limit:
        raise ValueError(f"单条输入超过 {limit:,} 个字符。")
    if not problem:
        parse_run_input(value)
        return
    defaults = problem["default_input"]
    if not isinstance(value, dict) or set(value) != set(defaults):
        raise ValueError("本题输入字段为 " + "、".join(defaults) + "。")
    for key, sample in defaults.items():
        item = value[key]
        if isinstance(sample, list):
            if not isinstance(item, list) or not all(
                type(element) is int or (key == "root" and element is None) for element in item
            ):
                raise ValueError(f"{key} 应为" + ("整数与 null 组成的数组。" if key == "root" else "整数数组。"))
            if key in problem.get("ordered_args", ()) and item != sorted(item):
                raise ValueError(f"{key} 必须按升序排列。")
        elif type(item) is not int or item < problem.get("min_args", {}).get(key, item):
            raise ValueError(f"{key} 应为" + ("非负整数。" if key in problem.get("min_args", {}) else "整数。"))


def parse_user_cases(cases, problem=None):
    if not isinstance(cases, list) or len(cases) > MAX_USER_CASES:
        raise ValueError(f"用例应为 JSON 数组，最多 {MAX_USER_CASES} 条。")
    for index, case in enumerate(cases, 1):
        if not isinstance(case, dict) or set(case) != {"input", "expected"}:
            raise ValueError(f"第 {index} 条用例须包含 input 和 expected 两项。")
        validate_case_input(case["input"], problem)
        case_input = case["input"]
        limit = PROGRAM_CASE_SIZE if isinstance(case_input, dict) and "$run" in case_input and not problem else DEFAULT_CASE_SIZE
        if len(case_key(case["expected"])) > limit:
            raise ValueError(f"第 {index} 条用例的期望输出过长。")
    return [{**case, "source": "user"} for case in cases]


def field_variants(value):
    if isinstance(value, list):
        exemplar = next((v for v in value if type(v) is int), 1)
        yield from ([], [exemplar], [0], [-1, 0], [exemplar, exemplar], [2, -1, 0, 2])
        if value:
            yield value[:len(value) // 2]
            yield value[1:]
            yield value[:-1]
    elif type(value) is int:
        yield from (0, 1, -1, value - 1, value + 1, value // 2, value + 2, value + 3, -2)


def generic_variants(value, depth=0):
    if isinstance(value, bool):
        yield not value
    elif isinstance(value, (int, float)):
        yield from (0, 1, -1, value // 2, value - 1, value + 1)
    elif isinstance(value, str):
        yield from ("", value[:1], value[:len(value) // 2], value.upper(), value.lower(), " " + value + " ")
    elif isinstance(value, list):
        yield from ([], value[:1], value[-1:], value[1:], value[:len(value) // 2], value[::-1], value[:1] * 2)
        if depth < 3:
            for index, item in enumerate(value[:2]):
                for replacement in islice(generic_variants(item, depth + 1), 4):
                    yield [*value[:index], replacement, *value[index + 1:]]
    elif isinstance(value, dict):
        yield {}
        yield dict(list(value.items())[:1])
        yield dict(list(value.items())[1:])
        if depth < 3:
            for key, item in islice(value.items(), 4):
                for replacement in islice(generic_variants(item, depth + 1), 3):
                    yield {**value, key: replacement}


def generated_inputs(problem, input_value):
    """Round-robin boundary mutations so every argument receives coverage."""
    yield input_value
    envelope = input_value.get("$run") if not problem and isinstance(input_value, dict) else None
    if envelope is not None:
        # Only mutate function arguments. Keep stdin and workspace contents from the selected run.
        config = parse_run_input(input_value)
        if config.mode == "script":
            return
        for candidate in generated_inputs(None, config.args):
            if case_key(candidate) != case_key(config.args):
                yield {"$run": {**envelope, "args": candidate}}
        return
    fields = list(input_value) if isinstance(input_value, dict) else list(range(len(input_value)))
    mutate = field_variants if problem else generic_variants
    variants = [mutate(input_value[key]) for key in fields]
    sentinel = object()
    for round_values in zip_longest(*variants, fillvalue=sentinel):
        for key, value in zip(fields, round_values):
            if value is sentinel:
                continue
            if problem and key in problem.get("ordered_args", ()):
                value = sorted(value)
            candidate = input_value.copy()
            candidate[key] = value
            try:
                validate_case_input(candidate, problem)
            except ValueError:
                continue
            yield candidate
            # Jointly exercise membership and near-boundaries when there is a target.
            if problem and key == "nums" and value and "target" in candidate:
                yield {**candidate, "target": value[-1]}


def shrink_inputs(problem, value):
    """Only propose simpler, valid inputs. Callers verify failures through the oracle."""
    baseline = input_size(value)
    seen = set()
    for candidate in generated_inputs(problem, value):
        key = case_key(candidate)
        if key not in seen and input_size(candidate) < baseline:
            seen.add(key)
            yield candidate


def accepted_result(actual, expected, problem=None, input_value=None, source=None):
    if not problem or source == "user":
        return json_values_equal(actual, expected)
    policy = problem.get("result_policy")
    if policy == "matching_index" and expected != -1:
        nums = input_value["nums"]
        return type(actual) is int and 0 <= actual < len(nums) and nums[actual] == input_value["target"]
    if policy == "matching_pair" and expected != []:
        nums = input_value["nums"]
        if not isinstance(actual, list) or len(actual) != 2 or any(type(i) is not int for i in actual):
            return False
        left, right = actual
        return 0 <= left < right < len(nums) and nums[left] + nums[right] == input_value["target"]
    return json_values_equal(actual, expected)


def json_values_equal(left, right):
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(json_values_equal(a, b) for a, b in zip(left, right))
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(json_values_equal(left[key], right[key]) for key in left)
    if isinstance(left, bool) or isinstance(right, bool):
        return type(left) is type(right) and left == right
    return left == right
