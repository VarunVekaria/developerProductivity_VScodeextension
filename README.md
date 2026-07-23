# While You Were Away

A VS Code extension that catches you up on a GitHub repository: it reads the commits (and the files they changed) pushed since you last looked, sends them to an LLM, and shows a per-engineer briefing - "X refactored the auth flow, Y fixed the flaky tests" - in a webview panel.

## How it works

1. Detects the GitHub repo from the open workspace's `origin` remote.
2. Fetches commits on the default branch since your **last viewed** timestamp via the GitHub REST API (first run defaults to the last 24 hours), including per-file diffs.
3. Sends the commits, grouped by author, to the OpenAI API (structured JSON output) to generate a narrative summary per engineer.
4. Renders per-engineer cards (avatar, summary, highlights, commit links) in a webview. The "last viewed" timestamp updates after each successful view.

## Setup

```bash
npm install
npm run compile
```

Then press **F5** in VS Code to launch the Extension Development Host, open a folder that is a GitHub repo clone, and run:

- **While You Were Away: Show Summary** (also available from the `$(history) Away Summary` status-bar item)

On first run you'll be prompted for:

- A **GitHub personal access token** with read access to the repo (`Contents: Read` fine-grained PAT, or classic `repo` scope).
- An **OpenAI API key** (`sk-...`) from platform.openai.com.

Both are stored in VS Code's SecretStorage (OS keychain), never in settings files. Update them anytime with the **Set GitHub Token** / **Set OpenAI API Key** commands.

## Commands

| Command | What it does |
|---|---|
| `While You Were Away: Show Summary` | Fetch + summarize + show the panel |
| `While You Were Away: Reset Last Viewed` | Forget the timestamp; next run uses the default lookback |
| `While You Were Away: Set GitHub Token` | Store/replace the GitHub PAT |
| `While You Were Away: Set OpenAI API Key` | Store/replace the OpenAI key |

## Settings

| Setting | Default | Description |
|---|---|---|
| `whileYouWereAway.maxCommits` | 30 | Max commits to fetch details for and summarize per refresh |
| `whileYouWereAway.defaultLookbackHours` | 24 | Lookback window on the very first run |
| `whileYouWereAway.openaiModel` | `gpt-4o-mini` | OpenAI model used to generate the summaries |

## Notes / current limitations

- Summarizes the **default branch** only; commits on unmerged feature branches aren't included yet.
- Large diffs are truncated (first ~1200 chars of each file patch, first 12 files per commit) to keep token usage reasonable.
- Commit diffs are sent to the OpenAI API for summarization - don't use it on repos whose code must not leave your machine.

