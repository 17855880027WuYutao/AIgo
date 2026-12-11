import { record } from './runPresentation';

function scalar(value: unknown) {
  if (value === null) return '空';
  if (value === undefined) return '—';
  if (typeof value === 'boolean') return value ? '真' : '假';
  if (typeof value === 'string') return value || '空字符串';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return `列表（${value.length} 项）`;
  return '对象';
}

function different(value: unknown, before: unknown) {
  return JSON.stringify(value) !== JSON.stringify(before);
}

export function VisibleValue({ value, previous, compact = false }: {
  value: unknown; previous?: unknown; compact?: boolean;
}) {
  if (Array.isArray(value)) {
    if (!value.length) return <span className="muted">空列表</span>;
    const rows = value.slice(0, 16).map(record);
    if (!compact && rows.every((row) => row !== null)) {
      const columns = [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))].slice(0, 8);
      if (columns.length) {
        const previousRows = Array.isArray(previous) ? previous.map(record) : [];
        return (
          <div className="visible-table-scroll" tabIndex={0}>
            <table className="visible-table">
              <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
              <tbody>{rows.map((row, index) => {
                const identity = row?.id;
                const before = typeof identity === 'string' || typeof identity === 'number'
                  ? previousRows.find((old) => old?.id === identity)
                  : previousRows[index];
                return (
                  <tr key={index}>{columns.map((column) => {
                    const item = row?.[column];
                    const changed = previous !== undefined && different(item, before?.[column]);
                    return <td key={column}>
                      <span key={JSON.stringify(item)} className={changed ? 'value-changed' : undefined}>{scalar(item)}</span>
                    </td>;
                  })}</tr>
                );
              })}</tbody>
            </table>
            {value.length > rows.length && <span className="muted">共 {value.length} 行，显示前 {rows.length} 行</span>}
          </div>
        );
      }
    }
    return (
      <div className="value-tokens">{value.slice(0, 16).map((item, index) => (
        <span key={index} className={Array.isArray(previous) && different(item, previous[index]) ? 'value-changed' : undefined}>
          {scalar(item)}
        </span>
      ))}{value.length > 16 && <span className="muted">共 {value.length} 项</span>}</div>
    );
  }
  const fields = record(value);
  if (fields && !compact) {
    const entries = Object.entries(fields).slice(0, 12);
    return entries.length ? <dl className="visible-fields">{entries.map(([key, item]) => (
      <div key={key}><dt>{key}</dt><dd><VisibleValue value={item} compact /></dd></div>
    ))}</dl> : <span className="muted">空对象</span>;
  }
  return <span className="value-text">{scalar(value)}</span>;
}

export function StateTable({ state, previous, watch }: {
  state: Record<string, unknown>;
  previous?: Record<string, unknown>;
  watch?: boolean;
}) {
  const entries = Object.entries(state);
  if (!entries.length) return null;
  return (
    <section className="observed-state" aria-label={watch ? '状态回放' : '最终数据'}>
      <h4>{watch ? '数据变化' : '最终数据'}</h4>
      {entries.map(([name, value]) => (
        <div key={name} className="observed-field">
          <span className="observed-label">{name}</span>
          <VisibleValue value={value} previous={previous?.[name]} />
        </div>
      ))}
    </section>
  );
}
