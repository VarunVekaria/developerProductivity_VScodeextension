import * as vscode from "vscode";
import { CommitDetail } from "./github";
import { AwaySummary } from "./summarizer";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderSummaryHtml(
  repoName: string,
  sinceIso: string,
  summary: AwaySummary,
  commits: CommitDetail[]
): string {
  const avatars = new Map<string, string>();
  const commitsByAuthor = new Map<string, CommitDetail[]>();
  for (const c of commits) {
    if (c.avatarUrl) {
      avatars.set(c.authorLogin, c.avatarUrl);
    }
    if (!commitsByAuthor.has(c.authorLogin)) {
      commitsByAuthor.set(c.authorLogin, []);
    }
    commitsByAuthor.get(c.authorLogin)!.push(c);
  }

  const cards = summary.engineers
    .map((e) => {
      const avatar = avatars.get(e.name);
      const avatarHtml = avatar
        ? `<img class="avatar" src="${esc(avatar)}" alt="" />`
        : `<div class="avatar avatar-fallback">${esc(e.name.slice(0, 2).toUpperCase())}</div>`;
      const highlights = e.highlights.map((h) => `<li>${esc(h)}</li>`).join("");
      const authorCommits = (commitsByAuthor.get(e.name) ?? [])
        .map(
          (c) =>
            `<li><a href="${esc(c.htmlUrl)}"><code>${esc(c.sha.slice(0, 8))}</code></a> ${esc(
              c.message.split("\n")[0]
            )}</li>`
        )
        .join("");
      return `
      <div class="card">
        <div class="card-header">
          ${avatarHtml}
          <h2>${esc(e.name)}</h2>
          <span class="count">${commitsByAuthor.get(e.name)?.length ?? 0} commits</span>
        </div>
        <p class="summary">${esc(e.summary)}</p>
        <ul class="highlights">${highlights}</ul>
        <details>
          <summary>Commits</summary>
          <ul class="commits">${authorCommits}</ul>
        </details>
      </div>`;
    })
    .join("\n");

  const sinceLocal = new Date(sinceIso).toLocaleString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <style>
    body {
      font-family: var(--vscode-font-family);
      color: var(--vscode-foreground);
      padding: 16px 24px;
      max-width: 860px;
      margin: 0 auto;
    }
    h1 { font-size: 1.4em; margin-bottom: 4px; }
    .meta { color: var(--vscode-descriptionForeground); margin-bottom: 12px; }
    .overview {
      background: var(--vscode-textBlockQuote-background);
      border-left: 4px solid var(--vscode-textBlockQuote-border);
      padding: 10px 14px;
      margin-bottom: 20px;
      border-radius: 4px;
    }
    .card {
      border: 1px solid var(--vscode-panel-border);
      border-radius: 8px;
      padding: 14px 18px;
      margin-bottom: 16px;
      background: var(--vscode-editorWidget-background);
    }
    .card-header { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
    .card-header h2 { font-size: 1.1em; margin: 0; flex: 1; }
    .count { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
    .avatar { width: 32px; height: 32px; border-radius: 50%; }
    .avatar-fallback {
      display: flex; align-items: center; justify-content: center;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      font-size: 0.8em; font-weight: bold;
    }
    .summary { margin: 6px 0 10px 0; line-height: 1.5; }
    ul.highlights { margin: 0 0 10px 0; padding-left: 20px; }
    ul.highlights li { margin-bottom: 4px; }
    details summary { cursor: pointer; color: var(--vscode-textLink-foreground); font-size: 0.9em; }
    ul.commits { padding-left: 20px; font-size: 0.9em; }
    ul.commits code { color: var(--vscode-textPreformat-foreground); }
    a { color: var(--vscode-textLink-foreground); text-decoration: none; }
    a:hover { text-decoration: underline; }
    button.refresh {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none; border-radius: 4px;
      padding: 6px 14px; cursor: pointer;
      margin-bottom: 16px;
    }
    button.refresh:hover { background: var(--vscode-button-hoverBackground); }
  </style>
</head>
<body>
  <h1>While you were away &mdash; ${esc(repoName)}</h1>
  <div class="meta">Showing changes since ${esc(sinceLocal)}</div>
  <button class="refresh" id="refresh">Refresh</button>
  <div class="overview">${esc(summary.overview)}</div>
  ${cards}
  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById('refresh').addEventListener('click', () => {
      vscode.postMessage({ command: 'refresh' });
    });
  </script>
</body>
</html>`;
}
