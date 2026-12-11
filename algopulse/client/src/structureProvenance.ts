import { pythonLanguage } from '@codemirror/lang-python';
import { restoreEditTracking, type EditTracking } from './editTracking.ts';

type PythonNode = ReturnType<typeof pythonLanguage.parser.parse>['topNode'];
interface TokenEvidence {
  total: number;
  direct: number;
  imported: number;
  unknown: number;
}
export interface StructureEvidence {
  incomplete: boolean;
  units: ({ line: number } & TokenEvidence)[];
  tokens: TokenEvidence;
}

const CONTAINERS = new Set(['Script', 'Body', 'MatchBody', 'StatementGroup', 'DecoratedStatement']);
const SCAFFOLDING = new Set(['PassStatement', 'ImportStatement']);
const BLOCK_ONLY = new Set(['try', 'else', 'finally']);
const TRIVIA = new Set(['Comment', ';']);
const STRING_TOKENS = new Set(['String', 'FormatString']);
const SOURCES = { direct: 'direct', paste: 'imported', other: 'unknown', unknown: 'unknown' } as const;
const emptyEvidence = (): TokenEvidence => ({ total: 0, direct: 0, imported: 0, unknown: 0 });

export function assessStructureProvenance(code: string, tracking?: EditTracking): StructureEvidence {
  const tree = pythonLanguage.parser.parse(code);
  const result: StructureEvidence = {
    incomplete: false, units: [], tokens: emptyEvidence(),
  };
  tree.iterate({ enter: (node) => { if (node.type.isError) result.incomplete = true; } });
  if (result.incomplete) return result;

  const { spans } = restoreEditTracking(tracking, code.length);
  const lineStarts = [0];
  for (let index = code.indexOf('\n'); index >= 0; index = code.indexOf('\n', index + 1)) lineStarts.push(index + 1);
  let line = 1;
  let spanIndex = 0;

  function measureAnchors(node: PythonNode, evidence: TokenEvidence) {
    if (TRIVIA.has(node.name) || node.to <= node.from) return;
    if (node.firstChild && !STRING_TOKENS.has(node.name)) {
      for (let child: PythonNode | null = node.firstChild; child; child = child.nextSibling) {
        // Grouping parentheses with no effect on the parsed expression are neutral.
        if (node.name === 'ParenthesizedExpression' && (child.name === '(' || child.name === ')')) continue;
        measureAnchors(child, evidence);
      }
      return;
    }
    while (spans[spanIndex]?.end <= node.from) spanIndex++;
    evidence.total++;
    const first = spans[spanIndex];
    if (first.end >= node.to) {
      evidence[SOURCES[first.origin]]++;
      return;
    }

    // A token has mass one, even when its text spans several provenance segments.
    const parts = emptyEvidence();
    let from = node.from;
    for (let index = spanIndex; from < node.to; index++) {
      const span = spans[index];
      const end = Math.min(node.to, span.end);
      const length = Array.from(code.slice(from, end)).length;
      parts[SOURCES[span.origin]] += length;
      parts.total += length;
      from = end;
    }
    evidence.direct += parts.direct / parts.total;
    evidence.imported += parts.imported / parts.total;
    evidence.unknown += parts.unknown / parts.total;
  }

  function addUnit(nodes: PythonNode[]) {
    const first = nodes[0];
    if (!first) return;
    const evidence = emptyEvidence();
    for (const node of nodes) measureAnchors(node, evidence);
    if (!evidence.total) return;
    while (lineStarts[line] <= first.from) line++;
    result.units.push({ line, ...evidence });
    result.tokens.total += evidence.total;
    result.tokens.direct += evidence.direct;
    result.tokens.imported += evidence.imported;
    result.tokens.unknown += evidence.unknown;
  }

  function visit(node: PythonNode) {
    if (SCAFFOLDING.has(node.name) || TRIVIA.has(node.name)) return;
    if (node.name === 'ExpressionStatement' && node.firstChild?.name === 'String' && !node.firstChild.nextSibling) return;
    const container = CONTAINERS.has(node.name);
    const declaration = node.name === 'FunctionDefinition' || node.name === 'ClassDefinition';
    const body = node.getChild('Body') || node.getChild('MatchBody');
    if (declaration || container || body) {
      let header: PythonNode[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (container || child.name === 'Body' || child.name === 'MatchBody') {
          if (!declaration && header.some((item) => !BLOCK_ONLY.has(item.name))) addUnit(header);
          header = [];
          visit(child);
        } else if (!declaration && !TRIVIA.has(child.name)) {
          header.push(child);
        }
      }
    } else if (node.name.endsWith('Statement') || node.name === 'Decorator') {
      addUnit([node]);
    }
  }
  visit(tree.topNode);
  return result;
}
