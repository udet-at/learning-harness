// Entry point. The built artifact embeds the content package as <script type="application/json" id="learning-content">;
// during development it is fetched from ?content=<url>.
import { selectStore } from "./storage/select.js";
import { startApp } from "./ui/app.js";

async function loadContent() {
  const embedded = document.getElementById("learning-content");
  if (embedded) return JSON.parse(embedded.textContent);
  const url = new URLSearchParams(location.search).get("content");
  if (!url) throw new Error("No content package: embed one or pass ?content=<url>");
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Content package not found: ${url}`);
  return response.json();
}

export async function main(root = document.getElementById("app")) {
  try {
    const content = await loadContent();
    const serverUrl = location.protocol.startsWith("http") ? location.origin : null;
    const store = await selectStore({ course: content.course.id, serverUrl });
    return await startApp({ root, content, store });
  } catch (error) {
    root.textContent = `Error: ${error.message}`;
    console.error(error);
  }
}

main();
