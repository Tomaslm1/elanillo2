// Mismos diagramas que genera el backend (ideator/diagrams.js), calculados
// en el navegador para que se actualicen mientras editas.
const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_]/g, '_') || 'x';
const label = (s) => String(s || '').replace(/["\n\r|]/g, ' ').slice(0, 80);
const base = (t) => String(t || 'text').toUpperCase().replace(/\(.*\)$/, '').toLowerCase();

export function erDiagram(db) {
  const lines = ['erDiagram'];
  (db.entities || []).forEach((e) => {
    if (!e.name) return;
    lines.push(`  ${safe(e.name)} {`);
    (e.attributes || []).filter((a) => a.name).forEach((a) => {
      const keys = [a.primaryKey && 'PK', a.references && 'FK', a.unique && !a.primaryKey && 'UK'].filter(Boolean).join(',');
      lines.push(`    ${safe(base(a.type))} ${safe(a.name)}${keys ? ` ${keys}` : ''}`);
    });
    lines.push('  }');
  });
  const card = { '1:1': '||--||', '1:N': '||--o{', 'N:M': '}o--o{' };
  const drawn = new Set();
  (db.relations || []).forEach((r) => {
    if (!r.from || !r.to) return;
    lines.push(`  ${safe(r.from)} ${card[r.type] || '||--o{'} ${safe(r.to)} : "${label(r.description) || r.type}"`);
    drawn.add(`${r.from}>${r.to}`);
    drawn.add(`${r.to}>${r.from}`);
  });
  (db.entities || []).forEach((e) =>
    (e.attributes || [])
      .filter((a) => a.references?.entity)
      .forEach((a) => {
        if (drawn.has(`${a.references.entity}>${e.name}`)) return;
        drawn.add(`${a.references.entity}>${e.name}`);
        lines.push(`  ${safe(a.references.entity)} ||--o{ ${safe(e.name)} : "${safe(a.name)}"`);
      })
  );
  return lines.length > 1 ? lines.join('\n') : '';
}

export function navigationMap(fe) {
  const lines = ['flowchart LR'];
  (fe.screens || []).forEach((s) => lines.push(`  ${safe(s.id)}["${label(s.name)}"]`));
  (fe.navigation || []).forEach((n) => {
    const t = label(n.trigger);
    lines.push(`  ${safe(n.from)} -->${t ? `|${t}|` : ''} ${safe(n.to)}`);
  });
  return lines.length > 1 ? lines.join('\n') : '';
}
