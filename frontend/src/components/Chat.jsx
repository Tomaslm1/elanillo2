import { useEffect, useRef, useState } from 'react';
import Markdown from './Markdown';

export default function Chat({ greeting, messages, me, canWrite, disabledReason, busy, onSend, onEdit }) {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, busy]);

  const send = (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    onSend(text.trim()).then((ok) => ok && setText(''));
  };

  return (
    <div className="chat">
      <div className="chat-log" aria-live="polite">
        <div className="msg ai">
          <div className="msg-who">Ideator</div>
          <Markdown>{greeting}</Markdown>
        </div>
        {messages.map((m) =>
          m.role === 'USER' ? (
            <div key={m.id} className="msg user">
              <div className="msg-who">
                {m.author?.name || 'Colaborador'}
                {m.editedAt && <span className="muted"> (editado)</span>}
              </div>
              {editing?.id === m.id ? (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    onEdit(m.id, editing.text).then((ok) => ok && setEditing(null));
                  }}
                >
                  <textarea rows={3} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                  <div className="row">
                    <button className="btn tiny primary">Guardar</button>
                    <button type="button" className="btn tiny ghost" onClick={() => setEditing(null)}>Cancelar</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="pre">{m.content}</p>
                  {canWrite && m.author?.id === me && (
                    <button className="btn tiny ghost msg-edit" onClick={() => setEditing({ id: m.id, text: m.content })}>Editar</button>
                  )}
                </>
              )}
            </div>
          ) : (
            <div key={m.id} className="msg ai">
              <div className="msg-who">Ideator</div>
              <Markdown>{m.content}</Markdown>
            </div>
          )
        )}
        {busy && (
          <div className="msg ai thinking">
            <div className="msg-who">Ideator</div>
            <p>Pensando<span className="dots" /></p>
          </div>
        )}
        <div ref={endRef} />
      </div>
      {canWrite ? (
        <form className="chat-input" onSubmit={send}>
          <textarea
            rows={2}
            placeholder="Escribe tu respuesta…"
            value={text}
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
            disabled={busy}
            aria-label="Mensaje para Ideator"
          />
          <button className="btn primary" disabled={busy || !text.trim()}>Enviar</button>
        </form>
      ) : (
        <p className="chat-disabled muted small">{disabledReason}</p>
      )}
    </div>
  );
}
