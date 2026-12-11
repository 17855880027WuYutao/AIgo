"""Explain a failing outcome with executed definitions and enclosing conditions."""
import ast


def load_names(node):
    return {item.id for item in ast.walk(node) if isinstance(item, ast.Name) and isinstance(item.ctx, ast.Load)}


def base_names(target):
    if isinstance(target, ast.Name):
        return {target.id}
    if isinstance(target, (ast.Tuple, ast.List)):
        return set().union(*(base_names(item) for item in target.elts))
    if isinstance(target, ast.Starred):
        return base_names(target.value)
    if isinstance(target, (ast.Attribute, ast.Subscript)):
        return base_names(target.value)
    return set()


def assignment(node):
    if isinstance(node, ast.Assign):
        return (set().union(*(base_names(item) for item in node.targets)), load_names(node))
    if isinstance(node, (ast.AnnAssign, ast.AugAssign)) and node.value is not None:
        writes = base_names(node.target)
        return writes, load_names(node) | (writes if isinstance(node, ast.AugAssign) else set())
    if isinstance(node, (ast.For, ast.AsyncFor)):
        return base_names(node.target), load_names(node.iter)
    return set(), set()


def execution_influences(code, trace):
    select = trace.get('steps', [])
    if not select:
        return []
    tree = ast.parse(code)
    if trace.get('error_line'):
        outcome = next((step for step in reversed(select) if step['event'] == 'exception'
                        and step['line'] == trace['error_line']), None)
    else:
        index = trace.get('entry_step')
        entry = select[index] if index is not None else None
        outcome = next((step for step in reversed(select) if step['event'] == 'return' and entry
                        and step.get('frame_id') == entry.get('frame_id')), None)
    if not outcome or outcome.get('frame_id') is None:
        return []
    sources = code.splitlines()
    statements = {}
    conditions = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.stmt):
            continue
        finish = node.end_lineno
        if hasattr(node, 'body') and isinstance(node.body, list) and node.body:
            finish = max(node.lineno, node.body[0].lineno - 1)
        for line in range(node.lineno, finish + 1):
            statements[line] = node
        if isinstance(node, (ast.If, ast.While, ast.For)):
            regions = [(suite[0].lineno, suite[-1].end_lineno) for suite in (node.body, node.orelse) if suite]
            conditions.append((node.lineno, regions))

    origin = statements.get(outcome['line'])
    if origin is None or (outcome['event'] == 'return' and not isinstance(origin, ast.Return)):
        return []

    def guards(line):
        return {head for head, ranges in conditions if any(start <= line <= end for start, end in ranges) and head < line}

    wanted = load_names(origin)
    guarding = guards(outcome['line'])
    result, used_lines = [], {outcome['line']}
    for step in reversed(select[:outcome['step']]):
        line = step['line']
        if step['event'] != 'line' or step.get('frame_id') != outcome['frame_id']:
            continue
        statement = statements.get(line)
        writes, reads = assignment(statement)
        related = wanted & writes
        if related:
            wanted = (wanted - related) | reads
            guarding |= guards(line)
            label = '更新了 ' + '、'.join(sorted(related)[:4])
        elif line in guarding:
            test = getattr(statement, 'test', getattr(statement, 'iter', None))
            wanted |= load_names(test) if test is not None else set()
            label = '经过了这个条件或循环'
        else:
            continue
        if line not in used_lines and 1 <= line <= len(sources):
            used_lines.add(line)
            result.append({'line': line, 'step': step['step'], 'label': label, 'source': sources[line - 1].strip()[:180]})
            if len(result) >= 4:
                break
    return result
