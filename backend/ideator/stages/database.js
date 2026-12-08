const { str, arr, bool, strList, withIds, ruleItem, slug } = require('../util');

const TYPES = ['UUID', 'SERIAL', 'INTEGER', 'BIGINT', 'DECIMAL', 'BOOLEAN', 'VARCHAR', 'TEXT', 'DATE', 'TIMESTAMP', 'JSON', 'ENUM'];
const RELATION_TYPES = ['1:1', '1:N', 'N:M'];
const ON_DELETE = ['CASCADE', 'RESTRICT', 'SET NULL', 'NO ACTION'];

/** "varchar(255)" → { base: 'VARCHAR', full: 'VARCHAR(255)' } */
function parseType(t) {
  const full = str(t, 60).toUpperCase().replace(/\s+/g, '');
  const base = full.replace(/\(.*\)$/, '');
  return { base, full };
}

/**
 * Etapa 3 — Diseño de base de datos (EPIC 4, Sprint 6).
 * Modelo físico: entidades, atributos con tipos y restricciones (PK, FK,
 * unicidad, obligatoriedad), índices y relaciones. Se valida antes de
 * guardar, y al aprobarse queda como versión inmutable de referencia.
 */
module.exports = {
  key: 'DATABASE',
  title: 'Base de datos',
  description: 'Modelo físico: entidades, atributos, restricciones y relaciones.',
  greeting:
    'Vamos con los datos. Puedo generarte una propuesta de modelo a partir del problema y el MVP aprobados (botón "Generar propuesta"), o si prefieres conversamos primero: ¿hay algún dato que sepas que sí o sí hay que guardar?',
  goal:
    'Diseñar el modelo físico relacional (PostgreSQL) coherente con el problema, los usuarios y el MVP aprobados: entidades, atributos con tipo, PK, FK, unicidad, obligatoriedad, índices y relaciones con cardinalidad. En "description" de cada tabla escribe SOLO las restricciones que el esquema no expresa por sí mismo (únicos o índices parciales, CHECK entre columnas, transiciones que valida un trigger) y cita las reglas de negocio por su código (RN…) en vez de reescribirlas; lo que se pueda expresar como columna, unicidad o índice va en "attributes"/"indexes", y la descripción nunca contradice esos índices.',
  generatable: true,
  TYPES,
  schema: `{
  "entities": [{
    "id": "string", "name": "nombre_tabla en snake_case", "description": "string",
    "attributes": [{ "name": "snake_case", "type": "${TYPES.join('|')} (VARCHAR(n) / DECIMAL(p,s) permitido)", "primaryKey": false, "unique": false, "required": true, "default": "string o null", "references": { "entity": "tabla", "attribute": "columna" } , "onDelete": "CASCADE|RESTRICT|SET NULL|NO ACTION", "values": ["solo si type es ENUM: TODOS los valores permitidos, en snake_case"] }],
    "indexes": [{ "columns": ["columna"], "unique": false }]
  }],
  "relations": [{ "from": "tabla", "to": "tabla", "type": "1:1|1:N|N:M", "description": "string" }]
}
("references" es null si el atributo no es FK.)`,

  empty() {
    return { entities: [], relations: [] };
  },

  normalize(d = {}) {
    return {
      entities: withIds(
        arr(d.entities)
          .map((e) => ({
            id: e.id,
            name: slug(e.name) || '',
            description: str(e.description),
            attributes: arr(e.attributes)
              .map((a) => {
                const ref = a.references && a.references.entity ? a.references : null;
                return {
                  name: slug(a.name),
                  type: parseType(a.type).full || 'TEXT',
                  primaryKey: bool(a.primaryKey),
                  unique: bool(a.unique),
                  required: a.required === undefined ? true : bool(a.required),
                  default: a.default == null || a.default === '' ? null : str(a.default, 200),
                  references: ref ? { entity: slug(ref.entity), attribute: slug(ref.attribute) || 'id' } : null,
                  onDelete: ref ? (ON_DELETE.includes(String(a.onDelete).toUpperCase()) ? String(a.onDelete).toUpperCase() : 'RESTRICT') : null,
                  ...(parseType(a.type).base === 'ENUM' ? { values: strList(a.values, 80) } : {}),
                };
              })
              .filter((a) => a.name),
            indexes: arr(e.indexes)
              .map((i) => ({ columns: strList(i.columns).map(slug), unique: bool(i.unique) }))
              .filter((i) => i.columns.length),
          }))
          .filter((e) => e.name),
        'ent'
      ),
      relations: arr(d.relations)
        .map((r) => ({
          from: slug(r.from),
          to: slug(r.to),
          type: RELATION_TYPES.includes(r.type) ? r.type : '1:N',
          description: str(r.description, 4000),
        }))
        .filter((r) => r.from && r.to),
    };
  },

  /**
   * Valida restricciones del modelo. Devuelve errores legibles; si hay
   * alguno, una edición manual se rechaza con 422 y la etapa no se puede aprobar.
   */
  validate(d) {
    const errors = [];
    const names = new Map();
    d.entities.forEach((e) => {
      if (names.has(e.name)) errors.push(`La tabla "${e.name}" está repetida`);
      names.set(e.name, e);
    });

    d.entities.forEach((e) => {
      if (!e.attributes.length) errors.push(`La tabla "${e.name}" no tiene atributos`);
      const pks = e.attributes.filter((a) => a.primaryKey);
      if (!pks.length) errors.push(`La tabla "${e.name}" no tiene clave primaria (PK)`);

      const attrNames = new Set();
      e.attributes.forEach((a) => {
        if (attrNames.has(a.name)) errors.push(`"${e.name}.${a.name}" está repetido`);
        attrNames.add(a.name);
        if (!TYPES.includes(parseType(a.type).base)) errors.push(`"${e.name}.${a.name}" tiene un tipo inválido (${a.type})`);
        if (a.primaryKey && !a.required) errors.push(`"${e.name}.${a.name}" es PK y no puede ser opcional`);
        if (a.references) {
          const target = names.get(a.references.entity);
          if (!target) {
            errors.push(`La FK "${e.name}.${a.name}" apunta a la tabla "${a.references.entity}", que no existe`);
          } else {
            const targetAttr = target.attributes.find((t) => t.name === a.references.attribute);
            if (!targetAttr) {
              errors.push(`La FK "${e.name}.${a.name}" apunta a "${a.references.entity}.${a.references.attribute}", que no existe`);
            } else if (!targetAttr.primaryKey && !targetAttr.unique) {
              errors.push(`La FK "${e.name}.${a.name}" debe apuntar a una PK o columna única`);
            } else if (parseType(targetAttr.type).base !== parseType(a.type).base && !(parseType(targetAttr.type).base === 'SERIAL' && ['INTEGER', 'BIGINT'].includes(parseType(a.type).base))) {
              errors.push(`La FK "${e.name}.${a.name}" (${a.type}) no coincide en tipo con "${a.references.entity}.${a.references.attribute}" (${targetAttr.type})`);
            }
            if (a.onDelete === 'SET NULL' && a.required) {
              errors.push(`La FK "${e.name}.${a.name}" usa ON DELETE SET NULL pero es obligatoria`);
            }
          }
        }
      });
      e.indexes.forEach((i) => {
        i.columns.forEach((c) => {
          if (!attrNames.has(c)) errors.push(`El índice de "${e.name}" usa la columna "${c}", que no existe`);
        });
      });
    });

    d.relations.forEach((r) => {
      if (!names.has(r.from)) errors.push(`La relación ${r.from} → ${r.to} usa la tabla "${r.from}", que no existe`);
      if (!names.has(r.to)) errors.push(`La relación ${r.from} → ${r.to} usa la tabla "${r.to}", que no existe`);
    });
    return errors;
  },

  rules(d, ctx = {}) {
    const items = this.validate(d).map((msg, i) => ruleItem(`db.error.${i}`, msg));
    if (!d.entities.length) items.push(ruleItem('db.entities', 'Definir las entidades (tablas) del modelo'));
    const enumsWithout = d.entities.flatMap((e) => e.attributes.filter((a) => parseType(a.type).base === 'ENUM' && !a.values?.length).map((a) => `${e.name}.${a.name}`));
    if (enumsWithout.length) {
      items.push(ruleItem('db.enumValues', `Listar los valores permitidos de cada ENUM (${enumsWithout.slice(0, 4).join(', ')}${enumsWithout.length > 4 ? '…' : ''})`, 'open'));
    }

    const users = ctx.PROBLEM?.targetUsers || [];
    const hasUserTable = d.entities.some((e) => /user|usuario|cliente|account|cuenta/.test(e.name));
    if (users.length && d.entities.length && !hasUserTable) {
      items.push(ruleItem('db.users', 'El producto tiene usuarios objetivo pero el modelo no tiene una tabla de usuarios', 'open'));
    }
    if (users.length > 1 && d.entities.length) {
      const hasRole = d.entities.some((e) => e.attributes.some((a) => /rol|role|tipo/.test(a.name)) || /rol|role/.test(e.name));
      if (!hasRole) {
        items.push(ruleItem('db.roles', `Hay ${users.length} tipos de usuario pero el modelo no guarda roles/tipos de usuario`, 'open'));
      }
    }
    d.entities.forEach((e) => {
      const fks = e.attributes.filter((a) => a.references);
      fks.forEach((fk) => {
        const indexed = e.indexes.some((i) => i.columns[0] === fk.name) || fk.primaryKey || fk.unique;
        if (!indexed) items.push(ruleItem(`db.idx.${e.name}.${fk.name}`, `Agregar índice a la FK "${e.name}.${fk.name}"`, 'open'));
      });
    });
    return items;
  },
};

module.exports.parseType = parseType;
