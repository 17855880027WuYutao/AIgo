"""Small unseen input variants for checking transfer after an exercise."""
from itertools import islice

from test_cases import case_key, generated_inputs

VARIANTS = {
    "binary_search": ({"nums": [-9, -4, 2, 8], "target": 8}, "哪一步负责检查只剩一个候选元素的情况？"),
    "bubble_sort": ({"nums": [4, -2, 4, 1]}, "为什么一轮结束后，可以缩小下一轮比较的范围？"),
    "two_sum_sorted": ({"nums": [-9, -4, 1, 4, 12], "target": 8}, "当前两数之和偏小时，应该移动哪一侧的指针？"),
    "reverse_linked_list": ({"head": [12, -4, 12, 3]}, "改写 next 之前，需要保存哪个位置才能继续走完链表？"),
    "climb_stairs": ({"n": 9}, "从本阶出发的两条递归分支分别代表什么？"),
    "max_depth_tree": ({"root": [10, 5, 20, None, 8, None, None, 6]}, "子树深度合并到当前节点时，为什么还要计入当前节点？"),
}


def has_unique_answer(problem, value):
    policy = problem.get("result_policy")
    if policy == "matching_index":
        return value["nums"].count(value["target"]) <= 1
    if policy == "matching_pair":
        numbers, target = value["nums"], value["target"]
        return sum(a + b == target for index, a in enumerate(numbers) for b in numbers[index + 1:]) <= 1
    return True


def select_transfer(problem, tests, selected, previous=()):
    suggestion = VARIANTS.get(problem["id"])
    if not suggestion or not tests or not all(test["passed"] for test in tests):
        return None
    seed, question = suggestion
    seen = {case_key(test["input"]) for test in tests} | {case_key(selected)} | set(previous)
    for candidate in generated_inputs(problem, seed):
        if case_key(candidate) not in seen and has_unique_answer(problem, candidate):
            return {"input": candidate, "question": question}
    return None


def select_custom_transfer(tests, selected, oracle, previous=()):
    """Find another reference-valid input from already validated function arguments."""
    seen = {case_key(test["input"]) for test in tests} | {case_key(selected)} | set(previous)
    trials = 0
    for seed in islice((test["input"] for test in tests if test["source"] != "user"), 8):
        for candidate in islice(generated_inputs(None, seed), 10):
            key = case_key(candidate)
            if key not in seen:
                seen.add(key)
                trials += 1
                if oracle(candidate):
                    return {"input": candidate, "question": "先推演这组新输入。哪一步决定了最终返回值？"}
                if trials >= 8:
                    return None
    return None
