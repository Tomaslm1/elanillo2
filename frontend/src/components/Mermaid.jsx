import { useEffect, useId, useRef, useState } from 'react';

let mermaidPromise = null;
function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then(({ default: m }) => {
      m.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: {
          fontFamily: 'Atkinson Hyperlegible, system-ui, sans-serif',
          primaryColor: '#FFFFFF',
          primaryBorderColor: '#1E2A3A',
          primaryTextColor: '#1E2A3A',
          lineColor: '#5B6573',
          tertiaryColor: '#EEF2EE',
        },
      });
      return m;
    });
  }
  return mermaidPromise;
}

/**
 * Renderiza un diagrama Mermaid. Con `onNodeClick` los nodos son clicables
 * (se usa en el mapa de navegación para saltar al mockup de esa pantalla).
 * Zoom con los botones para que diagramas grandes sean navegables.
 */
export default function Mermaid({ chart, onNodeClick, zoomable = false }) {
  const id = useId().replace(/:/g, '');
  const ref = useRef(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    if (!chart) return undefined;
    loadMermaid()
      .then((m) => m.render(`m${id}${Date.now()}`, chart))
      .then(({ svg }) => {
        if (cancelled || !ref.current) return;
        ref.current.innerHTML = svg;
        setError('');
        if (onNodeClick) {
          ref.current.querySelectorAll('g.node').forEach((g) => {
            const nodeId = (g.id.match(/flowchart-(.+)-\d+$/) || [])[1];
            if (!nodeId) return;
            g.style.cursor = 'pointer';
            g.setAttribute('tabindex', '0');
            g.addEventListener('click', () => onNodeClick(nodeId));
            g.addEventListener('keydown', (e) => e.key === 'Enter' && onNodeClick(nodeId));
          });
        }
      })
      .catch(() => !cancelled && setError('No se pudo dibujar el diagrama.'));
    return () => {
      cancelled = true;
    };
  }, [chart, id, onNodeClick]);

  if (!chart) return null;
  return (
    <div className="diagram">
      {zoomable && (
        <div className="diagram-tools">
          <button className="btn tiny ghost" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Alejar">−</button>
          <span className="small muted">{Math.round(zoom * 100)}%</span>
          <button className="btn tiny ghost" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Acercar">+</button>
          <button className="btn tiny ghost" onClick={() => setZoom(1)}>Ajustar</button>
        </div>
      )}
      <div className="diagram-canvas">
        <div ref={ref} style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }} />
      </div>
      {error && <p className="notice error small">{error}</p>}
    </div>
  );
}
