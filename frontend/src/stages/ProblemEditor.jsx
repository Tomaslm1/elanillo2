import { Field, ItemList, Lines, uid } from './fields';

export default function ProblemEditor({ data, onChange, editable }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v });
  return (
    <div className="stack">
      <Field label="Problema" value={data.problem} onChange={set('problem')} editable={editable} multiline />
      <Field label="Contexto" value={data.context} onChange={set('context')} editable={editable} multiline />
      <Field label="Necesidad de fondo" value={data.need} onChange={set('need')} editable={editable} multiline />

      <ItemList
        title="Usuarios objetivo"
        items={data.targetUsers}
        onChange={set('targetUsers')}
        editable={editable}
        empty="Todavía no hay tipos de usuario. Cuéntale a Ideator quién tiene el problema."
        addLabel="Agregar tipo de usuario"
        make={() => ({ id: uid('usr'), name: '', description: '', characteristics: [], expectations: [] })}
        render={(u, up, ed) => (
          <div className="stack tight">
            <Field label="Tipo de usuario" value={u.name} onChange={(v) => up({ name: v })} editable={ed} />
            <Field label="Descripción" value={u.description} onChange={(v) => up({ description: v })} editable={ed} />
            <Lines label="Características" value={u.characteristics} onChange={(v) => up({ characteristics: v })} editable={ed} />
            <Lines label="Qué espera del producto" value={u.expectations} onChange={(v) => up({ expectations: v })} editable={ed} />
          </div>
        )}
      />

      <ItemList
        title="Resultados esperados"
        items={data.outcomes}
        onChange={set('outcomes')}
        editable={editable}
        empty="¿Cómo sabrás que el producto funcionó?"
        addLabel="Agregar resultado"
        make={() => ({ id: uid('out'), metric: '', target: '', description: '' })}
        render={(o, up, ed) => (
          <div className="grid-2">
            <Field label="Qué se mide" value={o.metric} onChange={(v) => up({ metric: v })} editable={ed} />
            <Field label="Meta" value={o.target} onChange={(v) => up({ target: v })} editable={ed} placeholder="Ej: 30% menos de tiempo" />
          </div>
        )}
      />
    </div>
  );
}
