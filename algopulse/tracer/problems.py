# -*- coding: utf-8 -*-
"""Curated algorithm problem bank for AlgoPulse."""

from typing import Dict, Any, List


PROBLEMS: Dict[str, Dict[str, Any]] = {
    "binary_search": {
        "id": "binary_search",
        "title": "二分查找边界定位",
        "difficulty": "简单",
        "visualizer": "array",
        "category": "数组与双指针",
        "knowledge_tags": ["边界条件", "二分查找", "循环不变量"],
        "description": (
            "给定一个按升序排列的整数数组 nums 和一个目标值 target，"
            "请在 nums 中搜索 target，如果存在则返回它的下标，否则返回 -1。"
        ),
        "function_name": "binary_search",
        "ordered_args": ("nums",),
        "result_policy": "matching_index",
        "default_input": {"nums": [1, 3, 5, 7, 9, 11, 13], "target": 13},
        "starter_code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    # 请补充循环条件与边界更新逻辑\n"
            "    return -1\n"
        ),
        "buggy_preset_code": (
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
        "reference_code": (
            "def binary_search(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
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
        "test_cases": [
            {"input": {"nums": [1, 3, 5, 7, 9], "target": 5}, "expected": 2},
            {"input": {"nums": [1, 3, 5, 7, 9], "target": 1}, "expected": 0},
            {"input": {"nums": [1, 3, 5, 7, 9], "target": 9}, "expected": 4},
            {"input": {"nums": [5], "target": 5}, "expected": 0},
            {"input": {"nums": [2, 4, 6], "target": 6}, "expected": 2},
            {"input": {"nums": [], "target": 3}, "expected": -1},
            {"input": {"nums": [-5, -1, 2], "target": -1}, "expected": 1},
            {"input": {"nums": [1, 3, 5], "target": 4}, "expected": -1},
        ],
    },
    "bubble_sort": {
        "id": "bubble_sort",
        "title": "冒泡排序越界诊断",
        "difficulty": "简单",
        "visualizer": "array",
        "method_policy": "no_builtin_sort",
        "category": "经典排序",
        "knowledge_tags": ["循环边界", "数组索引", "原地交换"],
        "description": (
            "给定一个整数数组 nums，请使用冒泡排序将数组按升序排列并返回。"
            "本题要求自己实现冒泡过程，请勿调用 sorted() 或 list.sort()。"
        ),
        "function_name": "bubble_sort",
        "default_input": {"nums": [6, 2, 8, 4, 1, 5]},
        "starter_code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    # 请完成双层循环排序\n"
            "    return arr\n"
        ),
        "buggy_preset_code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, n - i):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
        "reference_code": (
            "def bubble_sort(nums):\n"
            "    arr = list(nums)\n"
            "    n = len(arr)\n"
            "    for i in range(n):\n"
            "        for j in range(0, n - i - 1):\n"
            "            if arr[j] > arr[j + 1]:\n"
            "                arr[j], arr[j + 1] = arr[j + 1], arr[j]\n"
            "    return arr\n"
        ),
        "test_cases": [
            {"input": {"nums": [3, 1, 2]}, "expected": [1, 2, 3]},
            {"input": {"nums": [5, 4, 3, 2, 1]}, "expected": [1, 2, 3, 4, 5]},
            {"input": {"nums": [1]}, "expected": [1]},
            {"input": {"nums": []}, "expected": []},
            {"input": {"nums": [2, 2, 1]}, "expected": [1, 2, 2]},
            {"input": {"nums": [10, -2, 0, 7]}, "expected": [-2, 0, 7, 10]},
        ],
    },
    "two_sum_sorted": {
        "id": "two_sum_sorted",
        "title": "有序数组两数之和（双指针）",
        "difficulty": "中等",
        "visualizer": "array",
        "category": "数组与双指针",
        "knowledge_tags": ["双指针", "单调性收缩", "边界条件"],
        "description": (
            "给定升序整数数组 nums 与目标值 target，找出和为 target 的两个数，"
            "返回它们的下标列表 [i, j]（i < j）；若不存在则返回 []。"
        ),
        "function_name": "two_sum_sorted",
        "ordered_args": ("nums",),
        "result_policy": "matching_pair",
        "default_input": {"nums": [2, 5, 7, 11, 15, 19], "target": 18},
        "starter_code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    # 请使用双指针夹逼求解\n"
            "    return []\n"
        ),
        "buggy_preset_code": (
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
        "reference_code": (
            "def two_sum_sorted(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left < right:\n"
            "        total = nums[left] + nums[right]\n"
            "        if total == target:\n"
            "            return [left, right]\n"
            "        elif total < target:\n"
            "            left += 1\n"
            "        else:\n"
            "            right -= 1\n"
            "    return []\n"
        ),
        "test_cases": [
            {"input": {"nums": [2, 7, 11, 15], "target": 9}, "expected": [0, 1]},
            {"input": {"nums": [1, 3, 4, 8], "target": 11}, "expected": [1, 3]},
            {"input": {"nums": [2, 3, 4], "target": 6}, "expected": [0, 2]},
            {"input": {"nums": [1, 2], "target": 5}, "expected": []},
            {"input": {"nums": [5], "target": 10}, "expected": []},
            {"input": {"nums": [-3, 0, 2, 5], "target": 2}, "expected": [0, 3]},
        ],
    },
    "reverse_linked_list": {
        "id": "reverse_linked_list",
        "title": "单链表原地反转",
        "difficulty": "中等",
        "visualizer": "linked_list",
        "method_policy": "reverse_original_nodes",
        "category": "链表与指针",
        "knowledge_tags": ["指针保存", "链表断链风险", "迭代反转"],
        "description": (
            "给定单链表头节点 head（节点定义包含 val 与 next），"
            "请原地反转链表并返回新的头节点。"
        ),
        "function_name": "reverse_linked_list",
        "default_input": {"head": [1, 2, 3, 4, 5]},
        "starter_code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    # 请完成链表指针反转\n"
            "    return prev\n"
        ),
        "buggy_preset_code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "        curr = curr.next\n"
            "    return prev\n"
        ),
        "reference_code": (
            "def reverse_linked_list(head):\n"
            "    prev = None\n"
            "    curr = head\n"
            "    while curr is not None:\n"
            "        nxt = curr.next\n"
            "        curr.next = prev\n"
            "        prev = curr\n"
            "        curr = nxt\n"
            "    return prev\n"
        ),
        "test_cases": [
            {"input": {"head": [1, 2, 3]}, "expected": [3, 2, 1]},
            {"input": {"head": [1, 2]}, "expected": [2, 1]},
            {"input": {"head": [1]}, "expected": [1]},
            {"input": {"head": []}, "expected": []},
            {"input": {"head": [10, 20, 30, 40]}, "expected": [40, 30, 20, 10]},
            {"input": {"head": [5, 5, 1]}, "expected": [1, 5, 5]},
        ],
    },
    "climb_stairs": {
        "id": "climb_stairs",
        "title": "爬楼梯递归树与基线条件",
        "difficulty": "中等",
        "visualizer": "recursion_tree",
        "category": "递归与动态规划",
        "knowledge_tags": ["递归终止条件", "状态转移", "栈溢出风险"],
        "description": (
            "每次可以爬 1 或 2 个台阶，计算爬到第 n 阶共有多少种不同的走法（n >= 0，规定 n=0 时为 1 种）。"
        ),
        "function_name": "climb_stairs",
        "min_args": {"n": 0},
        "default_input": {"n": 4},
        "starter_code": (
            "def climb_stairs(n):\n"
            "    # 请补充递归终止条件与状态转移\n"
            "    return 0\n"
        ),
        "buggy_preset_code": (
            "def climb_stairs(n):\n"
            "    if n == 1:\n"
            "        return 1\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
        "reference_code": (
            "def climb_stairs(n):\n"
            "    if n <= 1:\n"
            "        return 1\n"
            "    return climb_stairs(n - 1) + climb_stairs(n - 2)\n"
        ),
        "test_cases": [
            {"input": {"n": 0}, "expected": 1},
            {"input": {"n": 1}, "expected": 1},
            {"input": {"n": 2}, "expected": 2},
            {"input": {"n": 3}, "expected": 3},
            {"input": {"n": 4}, "expected": 5},
            {"input": {"n": 5}, "expected": 8},
        ],
    },
    "max_depth_tree": {
        "id": "max_depth_tree",
        "title": "二叉树最大深度",
        "difficulty": "中等",
        "visualizer": "binary_tree",
        "category": "树与分治递归",
        "knowledge_tags": ["空节点判空", "分治合并", "树遍历"],
        "description": (
            "给定一棵二叉树的根节点 root（节点含 val, left, right），"
            "返回该二叉树的最大深度。"
        ),
        "function_name": "max_depth_tree",
        "default_input": {"root": [3, 9, 20, None, None, 15, 7]},
        "starter_code": (
            "def max_depth_tree(root):\n"
            "    # 请使用分治递归计算最大深度\n"
            "    return 0\n"
        ),
        "buggy_preset_code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 0\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return max(left_d, right_d)\n"
        ),
        "reference_code": (
            "def max_depth_tree(root):\n"
            "    if root is None:\n"
            "        return 0\n"
            "    left_d = max_depth_tree(root.left)\n"
            "    right_d = max_depth_tree(root.right)\n"
            "    return max(left_d, right_d) + 1\n"
        ),
        "test_cases": [
            {"input": {"root": []}, "expected": 0},
            {"input": {"root": [1]}, "expected": 1},
            {"input": {"root": [1, 2]}, "expected": 2},
            {"input": {"root": [3, 9, 20, None, None, 15, 7]}, "expected": 3},
            {"input": {"root": [1, 2, 3, 4, None, None, 5]}, "expected": 3},
            {"input": {"root": [1, None, 2, None, 3]}, "expected": 3},
        ],
    },
}


def list_problems_summary() -> List[Dict[str, Any]]:
    """Return problem summaries for the frontend API."""
    items: List[Dict[str, Any]] = []
    for prob in PROBLEMS.values():
        items.append({
            "id": prob["id"],
            "title": prob["title"],
            "difficulty": prob["difficulty"],
            "visualizer": prob["visualizer"],
            "category": prob["category"],
            "knowledge_tags": prob["knowledge_tags"],
            "description": prob["description"],
            "function_name": prob["function_name"],
            "default_input": prob["default_input"],
            "starter_code": prob["starter_code"],
            "buggy_preset_code": prob["buggy_preset_code"],
            "reference_code": prob["reference_code"],
        })
    return items


if __name__ == "__main__":
    import json
    print(json.dumps(list_problems_summary(), ensure_ascii=False))
