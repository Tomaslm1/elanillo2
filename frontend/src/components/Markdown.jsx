import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Mermaid from './Mermaid';

// Markdown seguro (react-markdown no ejecuta HTML) con tablas y bloques mermaid.
export default function Markdown({ children }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children: code, ...props }) {
            if (/language-mermaid/.test(className || '')) return <Mermaid chart={String(code)} />;
            return <code className={className} {...props}>{code}</code>;
          },
        }}
      >
        {children || ''}
      </ReactMarkdown>
    </div>
  );
}
