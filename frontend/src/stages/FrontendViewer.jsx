import { useCallback, useMemo, useState } from 'react';
import Mermaid from '../components/Mermaid';
import { navigationMap } from '../diagrams';

/** Mockup de baja fidelidad: cada componente es un bloque en orden vertical. */
function Wireframe({ screen }) {
  return (
    <div className="wire" aria-label={`Mockup de ${screen.name}`}>
      <div className="wire-bar"><span /><span /><span /></div>
      {screen.components.map((c, i) => (
        <div key={i} className={`wire-c w-${c.type}`}>
          <span className="wire-type">{c.type}</span>
          <span className="wire-label">{c.label}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Pantallas, mockups y mapa de navegación (Sprint 8). Haz clic en una
 * pantalla del mapa para ver su mockup.
 */
export default function FrontendViewer({ data }) {
  const screens = data.screens || [];
  const [sel, setSel] = useState(screens[0]?.id);
  const chart = useMemo(() => navigationMap(data), [data]);
  const onNode = useCallback((id) => {
    setSel(id);
    document.getElementById(`scr-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  if (!screens.length) return <p className="empty">Todavía no hay pantallas. Usa "Generar propuesta" para crearlas desde el MVP y la API aprobados.</p>;

  return (
    <div className="stack">
      <p className="small muted">Plataforma: {{ web: 'web', mobile: 'móvil', both: 'web y móvil' }[data.platform]}. Haz clic en una pantalla del mapa para ver su mockup.</p>
      {chart && <Mermaid chart={chart} onNodeClick={onNode} zoomable />}
      <div className="screens">
        {screens.map((s) => {
          const outgoing = (data.navigation || []).filter((n) => n.from === s.id);
          return (
            <article key={s.id} id={`scr-${s.id}`} className={`screen ${sel === s.id ? 'focus' : ''}`}>
              <header>
                <h4>{s.name}</h4>
                <p className="small muted">{s.purpose}</p>
              </header>
              <div className="screen-body">
                <Wireframe screen={s} />
                <div className="screen-meta small">
                  <p><strong>La ven:</strong> {s.roles.join(', ') || 'todos'}</p>
                  {s.roleVariants.length > 0 && (
                    <ul>{s.roleVariants.map((v) => <li key={v.role}><strong>{v.role}:</strong> {v.differences}</li>)}</ul>
                  )}
                  {s.endpoints.length > 0 && <p><strong>Usa:</strong> {s.endpoints.map((e) => <code key={e}>{e}</code>)}</p>}
                  {outgoing.length > 0 && (
                    <p>
                      <strong>Lleva a:</strong>{' '}
                      {outgoing.map((n) => (
                        <button key={n.to} className="btn tiny ghost" onClick={() => onNode(n.to)}>
                          {screens.find((x) => x.id === n.to)?.name} ({n.trigger})
                        </button>
                      ))}
                    </p>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
