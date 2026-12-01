import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FormattedReply } from "./FormattedReply";

it("renders Markdown structure without activating embedded content", () => {
  const text = [
    "## Repository",
    "",
    "- **Branch:** `main`",
    "- **Commit:** latest",
    "",
    "[Link](https://example.com) ![Image](https://example.com/asset)",
    "",
    "<iframe src='https://example.com'></iframe>",
  ].join("\n");

  const html = renderToStaticMarkup(createElement(FormattedReply, { text }));
  expect(html).toContain("<h2>Repository</h2>");
  expect(html).toContain("<ul>");
  expect(html).toContain("<li><strong>Branch:</strong> <code>main</code></li>");
  expect(html).toContain("Link");
  expect(html).not.toMatch(/<iframe|<img|<a\s|https:\/\//);
});
