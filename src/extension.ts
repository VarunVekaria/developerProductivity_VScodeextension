import * as vscode from "vscode";
import { detectRepo, fetchCommitsSince, RepoRef } from "./github";
import { summarize } from "./summarizer";
import { renderSummaryHtml } from "./panel";

const GH_TOKEN_KEY = "wywa.githubToken";
const OPENAI_KEY = "wywa.openaiApiKey";

let panel: vscode.WebviewPanel | undefined;

function lastViewedKey(ref: RepoRef): string {
  return `wywa.lastViewed.${ref.owner}/${ref.repo}`;
}

async function getSecret(
  context: vscode.ExtensionContext,
  key: string,
  promptTitle: string,
  placeholder: string
): Promise<string | undefined> {
  let value = await context.secrets.get(key);
  if (!value) {
    value = await vscode.window.showInputBox({
      title: promptTitle,
      placeHolder: placeholder,
      password: true,
      ignoreFocusOut: true,
    });
    if (value) {
      await context.secrets.store(key, value);
    }
  }
  return value;
}

async function showSummary(context: vscode.ExtensionContext): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    vscode.window.showErrorMessage("While You Were Away: open a folder with a GitHub repo first.");
    return;
  }

  let ref: RepoRef;
  try {
    ref = await detectRepo(folder.uri.fsPath);
  } catch (err) {
    vscode.window.showErrorMessage(
      `While You Were Away: could not detect a GitHub remote. ${err instanceof Error ? err.message : err}`
    );
    return;
  }

  const ghToken = await getSecret(
    context,
    GH_TOKEN_KEY,
    "GitHub Personal Access Token (repo read access)",
    "ghp_..."
  );
  if (!ghToken) {
    vscode.window.showWarningMessage("While You Were Away: a GitHub token is required.");
    return;
  }

  const openaiKey = await getSecret(
    context,
    OPENAI_KEY,
    "OpenAI API Key",
    "sk-..."
  );
  if (!openaiKey) {
    vscode.window.showWarningMessage("While You Were Away: an OpenAI API key is required.");
    return;
  }

  const config = vscode.workspace.getConfiguration("whileYouWereAway");
  const maxCommits = config.get<number>("maxCommits", 30);
  const lookbackHours = config.get<number>("defaultLookbackHours", 24);
  const model = config.get<string>("openaiModel", "gpt-4o-mini");

  const stored = context.globalState.get<string>(lastViewedKey(ref));
  const sinceIso =
    stored ?? new Date(Date.now() - lookbackHours * 60 * 60 * 1000).toISOString();

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `While You Were Away: catching up on ${ref.owner}/${ref.repo}...`,
        cancellable: false,
      },
      async (progress) => {
        progress.report({ message: "Fetching commits from GitHub..." });
        const commits = await fetchCommitsSince(ghToken, ref, sinceIso, maxCommits);

        if (commits.length === 0) {
          vscode.window.showInformationMessage(
            `No new commits in ${ref.owner}/${ref.repo} since ${new Date(sinceIso).toLocaleString()}.`
          );
          await context.globalState.update(lastViewedKey(ref), new Date().toISOString());
          return;
        }

        progress.report({ message: `Summarizing ${commits.length} commits...` });
        const summary = await summarize(openaiKey, model, sinceIso, commits);

        const html = renderSummaryHtml(`${ref.owner}/${ref.repo}`, sinceIso, summary, commits);
        if (!panel) {
          panel = vscode.window.createWebviewPanel(
            "whileYouWereAway",
            "While You Were Away",
            vscode.ViewColumn.One,
            { enableScripts: true }
          );
          panel.onDidDispose(() => {
            panel = undefined;
          });
          panel.webview.onDidReceiveMessage((msg) => {
            if (msg?.command === "refresh") {
              void showSummary(context);
            }
          });
        }
        panel.webview.html = html;
        panel.reveal();

        await context.globalState.update(lastViewedKey(ref), new Date().toISOString());
      }
    );
  } catch (err) {
    vscode.window.showErrorMessage(
      `While You Were Away failed: ${err instanceof Error ? err.message : err}`
    );
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = "$(history) Away Summary";
  statusBar.tooltip = "Show what changed while you were away";
  statusBar.command = "whileYouWereAway.show";
  statusBar.show();
  context.subscriptions.push(statusBar);

  context.subscriptions.push(
    vscode.commands.registerCommand("whileYouWereAway.show", () => showSummary(context)),

    vscode.commands.registerCommand("whileYouWereAway.resetLastViewed", async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) {
        return;
      }
      try {
        const ref = await detectRepo(folder.uri.fsPath);
        await context.globalState.update(lastViewedKey(ref), undefined);
        vscode.window.showInformationMessage(
          `Reset "last viewed" for ${ref.owner}/${ref.repo}. Next run will use the default lookback window.`
        );
      } catch (err) {
        vscode.window.showErrorMessage(
          `Could not detect repo: ${err instanceof Error ? err.message : err}`
        );
      }
    }),

    vscode.commands.registerCommand("whileYouWereAway.setGithubToken", async () => {
      const value = await vscode.window.showInputBox({
        title: "GitHub Personal Access Token",
        password: true,
        ignoreFocusOut: true,
      });
      if (value) {
        await context.secrets.store(GH_TOKEN_KEY, value);
        vscode.window.showInformationMessage("GitHub token saved.");
      }
    }),

    vscode.commands.registerCommand("whileYouWereAway.setOpenAIKey", async () => {
      const value = await vscode.window.showInputBox({
        title: "OpenAI API Key",
        password: true,
        ignoreFocusOut: true,
      });
      if (value) {
        await context.secrets.store(OPENAI_KEY, value);
        vscode.window.showInformationMessage("OpenAI API key saved.");
      }
    })
  );
}

export function deactivate(): void {}
