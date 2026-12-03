// Minimal, safe Markdown for content text: paragraphs, "- " lists, **bold**, *italic*, `code`, and fenced
// code blocks (``` on a line of its own, optional language after the fence; blank lines inside are kept).
// Everything is escaped first, so content can never inject markup.
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(text) {
  return escape(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

export function renderMarkdown(text = "") {
  // Fenced code blocks first, so blank lines inside them do not split paragraphs.
  const parts = String(text).split(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/m);
  return parts.map((part, i) => (i % 2 ? codeBlock(part) : paragraphs(part))).join("");
}

function codeBlock(code) {
  return `<pre class="code"><code>${escape(code.replace(/\n$/, ""))}</code></pre>`;
}

function paragraphs(text) {
  const out = [];
  for (const block of String(text).split(/\n\s*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim());
    if (lines.length === 0) continue;
    if (lines.every((l) => /^\s*-\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*-\s+/, ""))}</li>`).join("")}</ul>`);
    } else {
      out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
    }
  }
  return out.join("");
}
