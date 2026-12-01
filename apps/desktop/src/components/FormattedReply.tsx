import Markdown from "react-markdown";

export function FormattedReply({ text }: { text: string }) {
  return (
    <div className="formatted-reply">
      <Markdown skipHtml components={{
        a: ({ children }) => <span>{children}</span>,
        img: ({ alt }) => alt || null,
      }}>
        {text}
      </Markdown>
    </div>
  );
}
