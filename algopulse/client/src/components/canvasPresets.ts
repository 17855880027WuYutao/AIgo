import type { Draft } from './InputSettings';
import { ROOT_COMPONENT, type CanvasDocument, type CanvasFolder, type FunctionBoard } from './canvasBoard';
import type { Markups } from './canvasMarkups';

export const PRESET_LIBRARY_KEY = 'algopulse_preset_library_v1';

type Preset = { id: string; name: string; folder?: number; draft: Draft; board: FunctionBoard; markups?: Markups };
const source = (name: string, code: string, input: object, tests?: object[], referenceCode?: string, sampleProblemId?: string): Draft => ({
  entryPoint: name, code: code + '\n', input: JSON.stringify(input), tests: tests && JSON.stringify(tests),
  referenceCode, sampleProblemId,
});
const sample = (id: string, code: string, input: object): Draft => source(id, code, input, undefined, undefined, id);
const single = (name: string): FunctionBoard => ({ root: { x: 0, y: 0, width: 530 }, rootName: name, blocks: [], links: [] });
const emptyMarks = { notes: [], strokes: [] };

const filter = source('paid_orders', `def paid_orders(amounts):
    paid = []
    for amount in amounts:
        if amount > 0:
            paid.append(amount)
    return paid`, { amounts: [120, -10, 80, 0, 50] }, [
  { input: { amounts: [10, -2, 0, 4] }, expected: [10, 4] },
  { input: { amounts: [] }, expected: [] },
]);
const total = source('total_revenue', `def total_revenue(amounts):
    revenue = 0
    for amount in amounts:
        revenue += amount
    return revenue`, { amounts: [120, 80, 50] }, [{ input: { amounts: [3, 6] }, expected: 9 }]);
const count = source('order_count', `def order_count(amounts):
    return len(amounts)`, { amounts: [120, 80, 50] }, [{ input: { amounts: [3, 6] }, expected: 2 }]);
const report = source('sales_report', `def sales_report(revenue, count):
    average = revenue / count if count else 0
    return {
        "总销售额": revenue,
        "有效订单": count,
        "客单价": round(average, 2)
    }`, { revenue: 250, count: 3 }, [
  { input: { revenue: 250, count: 3 }, expected: { 总销售额: 250, 有效订单: 3, 客单价: 83.33 } },
]);

const binary = sample('binary_search', `def binary_search(nums, target):
    left, right = 0, len(nums) - 1
    while left < right:
        mid = (left + right) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1`, { nums: [1, 3, 5, 7, 9, 11, 13], target: 13 });
const bubble = sample('bubble_sort', `def bubble_sort(nums):
    for i in range(len(nums) - 1):
        for j in range(len(nums) - 1 - i):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]
    return nums`, { nums: [7, 2, 9, 1, 4] });
const linked = sample('reverse_linked_list', `def reverse_linked_list(head):
    prev = None
    curr = head
    while curr is not None:
        curr.next = prev
        prev = curr
        curr = curr.next
    return prev`, { head: [1, 2, 3, 4, 5] });
const depth = sample('max_depth_tree', `def max_depth_tree(root):
    if root is None:
        return 0
    left_depth = max_depth_tree(root.left)
    right_depth = max_depth_tree(root.right)
    return max(left_depth, right_depth) + 1`, { root: [3, 9, 20, null, null, 15, 7] });
const stairs = sample('climb_stairs', `def climb_stairs(n):
    if n <= 1:
        return 1
    return climb_stairs(n - 1) + climb_stairs(n - 2)`, { n: 4 });
const palindrome: Draft = {
  code: `def is_palindrome(text):
    clean = "".join(c.lower() for c in text if c.isalnum())
    return clean == clean[::-1]

while True:
    text = input("请输入一句话（空行结束）：")
    if not text:
        break
    if is_palindrome(text):
        print("是回文")
    else:
        print("不是回文")
`,
  input: JSON.stringify({ $run: { mode: 'script', stdin: 'Never odd or even\nPython\n' } }),
};

const presets: Preset[] = [
  { id: 'sales', name: '画布 1', draft: filter, board: {
    root: { x: 0, y: 25, width: 410 }, rootName: '有效订单', blocks: [
      { id: 'sales-total', name: '销售总额', geometry: { x: 780, y: 0, width: 410 }, draft: total },
      { id: 'sales-count', name: '计算订单数', geometry: { x: 780, y: 255, width: 410 }, draft: count },
      { id: 'sales-report', name: '营业报表', geometry: { x: 1330, y: 130, width: 510 }, draft: report },
    ], links: [
      { from: ROOT_COMPONENT, to: 'sales-total', parameter: 'amounts' },
      { from: ROOT_COMPONENT, to: 'sales-count', parameter: 'amounts' },
      { from: 'sales-total', to: 'sales-report', parameter: 'revenue' },
      { from: 'sales-count', to: 'sales-report', parameter: 'count' },
    ], groups: [{ id: 'sales-group', name: '营业指标', members: ['sales-total', 'sales-count'] }],
  }, markups: { strokes: [
    { id: 'sales-ink', ink: 'sage', width: 2.2, points: [{ x: 38, y: 320 }, { x: 110, y: 324 }, { x: 180, y: 323 }, { x: 248, y: 320 }] },
    { id: 'sales-highlight', ink: '#edb52e', width: 14, tool: 'highlighter', points: [{ x: 1355, y: 108 }, { x: 1500, y: 108 }] },
  ], notes: [{ id: 'sales-note', owner: ROOT_COMPONENT, anchor: { kind: 'point', point: { x: 80, y: 342 } },
    text: '退款和未支付订单先过滤；同一结果可同时传给两个函数。' }] } },
  { id: 'binary', name: '二分查找', folder: 1, draft: binary, board: single('binary_search.py'),
    markups: { strokes: [], notes: [{ id: 'binary-note', owner: ROOT_COMPONENT, anchor: { kind: 'range', span: { from: binary.code.indexOf('left < right'), to: binary.code.indexOf('left < right') + 'left < right'.length }, excerpt: 'left < right' }, text: '当左右边界相等时，还剩几个元素需要检查？' }] } },
  { id: 'bubble', name: '冒泡排序', folder: 1, draft: bubble, board: single('bubble_sort.py') },
  { id: 'linked', name: '链表反转', folder: 1, draft: linked, board: single('reverse_linked_list.py') },
  { id: 'trees', name: '树与递归', folder: 2, draft: depth, board: {
    root: { x: 0, y: 0, width: 500 }, rootName: '二叉树深度',
    blocks: [{ id: 'trees-stairs', name: '爬楼梯', geometry: { x: 840, y: 0, width: 495 }, draft: stairs }], links: [],
  } },
  { id: 'palindrome', name: '回文判断', folder: 2, draft: palindrome, board: single('palindrome.py') },
];

export function createPresetLibrary() {
  const folders: CanvasFolder[] = [1, 2].map((index) => ({ id: `preset-folder-${index}`, name: `文件夹 ${index}` }));
  const documents: CanvasDocument[] = [];
  const drafts: Record<string, Draft> = {};
  const boards: Record<string, FunctionBoard> = {};
  const markups: Record<string, Markups> = {};
  for (const preset of presets) {
    const id = `preset-${preset.id}`;
    documents.push({ id, name: preset.name, folderId: preset.folder ? folders[preset.folder - 1].id : undefined });
    drafts[id] = preset.draft;
    boards[`${id}:custom`] = preset.board;
    markups[`${id}:custom`] = preset.markups ?? emptyMarks;
  }
  return { documents, folders, drafts, boards, markups };
}
