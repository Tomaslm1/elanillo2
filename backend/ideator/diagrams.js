/**
 * Diagramas y artefactos derivados, generados de forma DETERMINÍSTICA a
 * partir de los datos de cada etapa (no por la IA): así siempre están
 * sincronizados con el modelo — si el modelo cambia, el diagrama cambia.
 */
const { parseType } = require('./stages/database');
const { code } = require('./util');

const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_]/g, '_') || 'x';
const label = (s) => String(s || '').replace(/["\n\r]/g, ' ').slice(0, 80);

/** Diagrama entidad-relación en sintaxis Mermaid (erDiagram). */
function erDiagram(db, { attributes = true } = {}) {
  const lines = ['erDiagram'];
  db.entities.forEach((e) => {
    if (!attributes) return;
    lines.push(`  ${safe(e.name)} {`);
    e.attributes.forEach((a) => {
      const keys = [a.primaryKey && 'PK', a.references && 'FK', a.unique && !a.primaryKey && 'UK'].filter(Boolean).join(',');
      const type = safe(parseType(a.type).base.toLowerCase());
      lines.push(`    ${type} ${safe(a.name)}${keys ? ` ${keys}` : ''}`);
    });
    lines.push('  }');
  });

  const card = { '1:1': '||--||', '1:N': '||--o{', 'N:M': '}o--o{' };
  const drawn = new Set();
  db.relations.forEach((r) => {
    lines.push(`  ${safe(r.from)} ${card[r.type] || '||--o{'} ${safe(r.to)} : "${label(r.description) || r.type}"`);
    drawn.add(`${r.from}>${r.to}`);
    drawn.add(`${r.to}>${r.from}`);
  });
  // Las FK que no están como relación explícita también se dibujan
  db.entities.forEach((e) => {
    e.attributes
      .filter((a) => a.references)
      .forEach((a) => {
        if (drawn.has(`${a.references.entity}>${e.name}`)) return;
        drawn.add(`${a.references.entity}>${e.name}`);
        lines.push(`  ${safe(a.references.entity)} ||--o{ ${safe(e.name)} : "${safe(a.name)}"`);
      });
  });
  return lines.join('\n');
}

/** Mapa de navegación entre pantallas en Mermaid (flowchart). */
function navigationMap(fe) {
  const lines = ['flowchart LR'];
  fe.screens.forEach((s) => lines.push(`  ${safe(s.id)}["${label(s.name)}"]`));
  fe.navigation.forEach((n) => {
    const t = label(n.trigger);
    lines.push(`  ${safe(n.from)} -->${t ? `|${t.replace(/\|/g, '/')}|` : ''} ${safe(n.to)}`);
  });
  return lines.join('\n');
}

/** DEFAULT válido en SQL: números, booleanos, NULL, funciones y literales ya citados van tal cual; el resto como texto. */
function sqlDefault(v) {
  const s = String(v).trim();
  if (/^-?\d+(\.\d+)?$/.test(s) || /^(true|false|null)$/i.test(s) || /^'.*'$/.test(s) || /\(.*\)/.test(s) || /^(CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|LOCALTIMESTAMP)$/i.test(s)) return s;
  return `'${s.replace(/'/g, "''")}'`;
}

/** Parte un texto en líneas de ~100 caracteres (para comentarios SQL). */
function wrap(text, width = 100) {
  const lines = [];
  let line = '';
  String(text).replace(/\s+/g, ' ').trim().split(' ').forEach((w) => {
    if (line && (line + ' ' + w).length > width) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  });
  if (line) lines.push(line);
  return lines;
}

/** DDL de PostgreSQL para el modelo (para los documentos finales). */
function sqlSchema(db) {
  const q = (s) => `"${s}"`;
  const typeSql = (t) => {
    const { base, full } = parseType(t);
    if (base === 'ENUM') return 'TEXT';
    if (base === 'JSON') return 'JSONB';
    if (base === 'TIMESTAMP') return 'TIMESTAMPTZ(3)';
    return full;
  };
  const tables = db.entities.map((e) => {
    const cols = e.attributes.map((a) => {
      const parts = [`  ${q(a.name)} ${typeSql(a.type)}`];
      if (a.required) parts.push('NOT NULL');
      if (a.default) parts.push(`DEFAULT ${sqlDefault(a.default)}`);
      if (a.values?.length) parts.push(`CHECK (${q(a.name)} IN (${a.values.map((v) => `'${String(v).replace(/'/g, "''")}'`).join(', ')}))`);
      return parts.join(' ');
    });
    const pk = e.attributes.filter((a) => a.primaryKey).map((a) => q(a.name));
    if (pk.length) cols.push(`  PRIMARY KEY (${pk.join(', ')})`);
    e.attributes
      .filter((a) => a.unique && !a.primaryKey)
      .forEach((a) => cols.push(`  UNIQUE (${q(a.name)})`));
    // La descripción aprobada también es restricción (parciales, compuestas, de transición): va como comentario
    const lines = [
      `${code(e.id) ? `${code(e.id)} · ` : ''}${e.name}`,
      ...(e.description ? wrap(`Reglas: ${e.description}`) : []),
    ];
    const doc = `${lines.map((l) => `-- ${l}`).join('\n')}\n`;
    return `${doc}CREATE TABLE ${q(e.name)} (\n${cols.join(',\n')}\n);`;
  });
  const fks = [];
  const idx = [];
  db.entities.forEach((e) => {
    e.attributes
      .filter((a) => a.references)
      .forEach((a) =>
        fks.push(
          `ALTER TABLE ${q(e.name)} ADD FOREIGN KEY (${q(a.name)}) REFERENCES ${q(a.references.entity)}(${q(a.references.attribute)}) ON DELETE ${a.onDelete || 'RESTRICT'};`
        )
      );
    e.indexes.forEach((i) =>
      idx.push(`CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ON ${q(e.name)} (${i.columns.map(q).join(', ')});`)
    );
  });
  // Una sola vez, no en cada tabla: qué significan las reglas escritas como comentario
  const header = db.entities.some((e) => e.description)
    ? `${wrap('Las "Reglas" escritas como comentario sobre cada tabla son obligatorias y se SUMAN a sus restricciones SQL (no las reemplazan): las que no aparecen como SQL se implementan en la migración con CHECK, UNIQUE o índice parcial, EXCLUDE o trigger.').map((l) => `-- ${l}`).join('\n')}\n\n`
    : '';
  return header + [...tables, ...idx, ...fks].join('\n\n');
}

module.exports = { erDiagram, navigationMap, sqlSchema };
