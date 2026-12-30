# AI Pattern

English | [한국어](README.ko.md)

A macOS app for garment pattern makers. Open a pattern DXF, say what you want to change, and the AI suggests a fix. Compare the new shape and measurements, apply the change, and save a new DXF.

[![Shortening a jacket, making its armhole shallower, and going back to an earlier version](docs/demo/ai-pattern-demo-en.gif)](docs/demo/ai-pattern-demo-en.mp4)

The demo shortens a sample jacket by 3 cm, makes the armhole 1 cm shallower, and then returns to the original. The time spent waiting for the AI is shortened. Click the image to open the [full video (50 seconds)](docs/demo/ai-pattern-demo-en.mp4).

> The app's interface and the AI's instructions are in Korean. Button and menu names below are given in Korean with a translation.

## What it does

- **Change a pattern in plain words.** Write something like "몸판 기장을 3cm 줄여 주세요" (shorten the body by 3 cm). If the request is unclear, the AI asks back.
- **Start from a template.** Pick a pattern by its drawing from **원형** (template) in the toolbar. The app comes with 11 templates, and you can add the DXF files you use often.
- **Point at a part.** Drag over the drawing, and the measurements of that part go along with your question.
- **Attach references.** Drop a technical sketch or a work order on the chat panel. It reads images, PDF, text and DXF files.
- **Compare before applying.** Changed lines are shown in orange, and measurements as `76.7 → 73.7`. With two or more solutions, click **모두 비교** (compare all) to see their drawings, changed measurements, and warning counts side by side. Pick a solution, then apply it.
- **Go back to any version.** Applied changes are listed in the history, which opens on the left when you click **수정 이력** (history) in the toolbar. They are still there when you open the file again.
- **Use workshop terms.** It knows the Korean sewing-room vocabulary, such as 사이바 (side panel), 미까시 (facing) and 이세 (ease).
- **See context usage.** Next to the send button, the app shows how much of the model's context window the last reply used when reported (or only the token count when the total size is not reported). Hover or focus it for details.

### What the AI can change by itself

| Part | Change |
|---|---|
| Length | Lengthen or shorten the body and sleeves |
| Armhole | Adjust the depth or the girth |
| Body and sleeve width | Adjust each piece or the whole finished girth |
| Neck and collar | Narrow the neck, raise the front neck, match the collar to the neckline |

What is possible depends on the drawing. The app tries each change first and tells the AI only about the ones that work. Other questions are answered in writing.

## Getting started

### Requirements

- A Mac with Apple silicon
- Node.js (tested with version 26)
- One of these AI connections:
  - Codex CLI, signed in
  - Antigravity CLI (`agy`), signed in. It is used automatically when Codex is not available.
  - A Claude API key. Once you add it in the app's settings, the app uses Claude.

### Run

```bash
git clone https://github.com/jdh4601/ai-pattern.git
cd ai-pattern
npm install
npm start
```

To build an app, run `npm run package`. It creates `release/mac-arm64/AI Pattern.app`. The signature is a temporary one, so the app runs only on the Mac that built it.

### Use

1. Press `⌘O` and open a DXF, or click **원형** (template) and pick one. Add your own files with **원형 폴더 열기** (open the template folder) in the same window.
2. Write what you want to change. If it helps, drag over the drawing or drop a file.
3. Click **수정안 보기** (show the change), check the shape and measurements, and click **적용하기** (apply).
4. Press `⌘E` to save a new DXF.

`⌘Z` undoes a change and `⇧⌘Z` redoes it.

## How measurements are handled

- The app calculates the measurements and the drawing, not the AI.
- If the AI writes a number that is not in the app's measurements, your question or your attachments, the app does not show it.
- The original DXF is never overwritten.
- When you ask a question, the question, its attachments and the drawing's measurements are sent to the AI service you connected. For drawings the app cannot measure, the position and shape of the lines are sent as well.

## Limitations

- When the shape of a piece does not show which end is up, the length can be changed only after you confirm the direction with **방향 확인** (confirm direction) in the status bar.
- The app often cannot change pieces whose name does not tell which part they are, or pieces with internal lines that touch the line to be changed.
- With a two-piece sleeve, you need to match the sleeve cap by hand after changing the armhole.
- Drawing lines and curves, slashing, editing notches and seam allowances, and grading are not supported.
- Always check seam allowances, notches and matching seams yourself before cutting.

## Development

| Command | What it does |
|---|---|
| `npm start` | Builds and opens the app |
| `npm run check` | Runs the type check and unit tests |
| `npm run e2e` | Tests the whole flow in a real app window. It uses a fake AI, so no account is needed |
| `npm run package` | Builds the macOS app |

Built with Electron, React and TypeScript.

| Folder | Contents |
|---|---|
| `src/core/` | Reading and writing DXF, measuring, changing the drawing |
| `src/canvas/` | The drawing view and its tools |
| `src/panel/` | The chat panel |
| `src/history/` | The version history |
| `src/ai/` | AI connections, prompts, and checks on the answers |
| `src/app/` | State, and the code that connects the parts |
| `electron/` | Files, menus and storage |

To teach the AI new terms or workshop practices, add a Markdown file that starts with `# Title` to `src/ai/knowledge/` and build again. Rules that must always be followed go in `src/ai/pattern-rules.md`. [AGENTS.md](AGENTS.md) (in Korean) lists which file to change for what.
