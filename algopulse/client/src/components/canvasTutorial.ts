import type { Draft } from './InputSettings';
import { ROOT_COMPONENT, type FunctionBoard, type FunctionGroup } from './canvasBoard';
import type { Attempt } from '../studyHistory';

export const TUTORIAL_SEEN_KEY = 'algopulse_canvas_tutorial_seen_v1';
export const TUTORIAL_ROOT = 'tutorial-even-squares';
export const TUTORIAL_SQUARE = 'tutorial-square';
export const TUTORIAL_COUNT = 'tutorial-count';
export const TUTORIAL_SUMMARY = 'tutorial-summary';

export const TUTORIAL_STEPS = ['pan', 'group', 'connect', 'run', 'inspect', 'trace', 'fix', 'verify', 'assistant', 'performance', 'originality'] as const;
export type TutorialStep = typeof TUTORIAL_STEPS[number] | 'done';
export type TutorialSession = { id: string; step: TutorialStep; draft: Draft; board: FunctionBoard; history: Record<string, Attempt[]> };

export function hasTutorialConnection(board: FunctionBoard) {
  return board.links.some(({ from, to, parameter }) => from === TUTORIAL_COUNT && to === TUTORIAL_SUMMARY && parameter === 'count');
}

export function isTutorialGroup(group: FunctionGroup) {
  return group.members.includes(TUTORIAL_SQUARE) && group.members.includes(TUTORIAL_COUNT);
}

export function createCanvasTutorial(): TutorialSession {
  const referenceCode = 'def square_all(values):\n    squares = []\n    for value in values:\n        squares.append(value * value)\n    return squares\n';
  return {
    id: crypto.randomUUID(),
    step: 'pan',
    history: {},
    draft: {
      entryPoint: 'get_evens',
      code: 'def get_evens(numbers):\n    evens = []\n    for number in numbers:\n        if number % 2 == 0:\n            evens.append(number)\n    return evens\n',
      input: '{"numbers":[1,2,3,4,5,6]}',
    },
    board: {
      root: { x: 0, y: 20, width: 380 },
      blocks: [
        {
          id: TUTORIAL_SQUARE, name: '逐个平方', geometry: { x: 745, y: 85, width: 426 },
          draft: {
            entryPoint: 'square_all', code: referenceCode.replace('value * value', 'value + value'),
            input: '{"values":[2,4,6]}', referenceCode,
            tests: '[{"input":{"values":[2]},"expected":[4]},{"input":{"values":[2,4,6]},"expected":[4,16,36]}]',
          },
        },
        {
          id: TUTORIAL_COUNT, name: '统计数量', geometry: { x: 745, y: 355, width: 426 },
          draft: { entryPoint: 'count_values', code: 'def count_values(values):\n    return len(values)\n', input: '{"values":[2,4,6]}' },
        },
        {
          id: TUTORIAL_SUMMARY, name: '合并成结果', geometry: { x: 1290, y: 223, width: 430 },
          draft: {
            entryPoint: 'summarize', code: 'def summarize(squares, count):\n    return {\n        "平方结果": squares,\n        "合计": sum(squares),\n        "数量": count,\n    }\n',
            input: '{}',
          },
        },
      ],
      links: [
        { from: ROOT_COMPONENT, to: TUTORIAL_SQUARE, parameter: 'values' },
        { from: ROOT_COMPONENT, to: TUTORIAL_COUNT, parameter: 'values' },
        { from: TUTORIAL_SQUARE, to: TUTORIAL_SUMMARY, parameter: 'squares' },
      ],
    },
  };
}
