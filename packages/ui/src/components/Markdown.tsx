import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/format";

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("prose-lore", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ children: linkChildren, node: _node, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer">
              {linkChildren}
            </a>
          ),
          // Campaign art is managed through the media pipeline; do not let
          // arbitrary Markdown load remote images/trackers in the browser.
          img: () => null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
