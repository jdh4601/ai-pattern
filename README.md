# AI Pattern

English | [한국어](README.ko.md)

A macOS app for garment pattern makers. Open a pattern DXF, describe a fitting problem or the change you want, and the AI suggests solutions. See each one on the drawing, check the measurements and seams, apply the one you choose, and save a new DXF.

[![Dragging over three parts of a polo shirt pattern, asking about a fitting problem, comparing ten solutions and applying one](docs/demo/ai-pattern-demo.gif)](docs/demo/ai-pattern-demo.mp4)

In the first fitting of this polo shirt, the front neck stands away and the back pulls. The demo selects three parts of the drawing, asks for ten solutions, compares them, moves the shoulder seam 4 mm forward, and saves a new DXF. The time spent waiting for the AI is shortened. Click the image to open the [full video (1 min 26 s)](docs/demo/ai-pattern-demo.mp4).

> The app's interface and the AI's answers are in Korean. Button and menu names below are given in Korean with a translation.

## What it does

### Ask

- **Use plain words.** Write a change, such as "소매 기장을 3cm 줄여 주세요" (shorten the sleeves by 3 cm), or a symptom, such as "앞목이 들떠요" (the front neck stands away). If the request is unclear, the AI asks back.
- **Point at the drawing.** Drag over a part, and its lines and measurements go along with your question. Hold `Shift` and drag to add more parts.
- **Attach references.** Drop a technical sketch or a work order on the chat panel. It reads images, PDF, text and DXF files.
- **Use workshop terms.** It knows the Korean sewing-room vocabulary, such as 사이바 (side panel), 미까시 (facing) and 이세 (ease).

### Compare and apply

- **See the change on the drawing.** The new lines appear in orange, with **취소** (cancel) and **적용** (apply) next to them. **원래 모양 보기** (show the original shape) switches back to the old lines.
- **Compare several solutions.** Ask for as many as you need. **모두 비교** (compare all) shows their drawings, changed measurements and warning counts side by side.
- **Check the seams.** The app compares the lengths of matching seams before and after the change. If the armhole and the sleeve cap no longer fit together, it warns you before you apply.
- **Go back to any version.** **수정 이력** (history) in the toolbar lists the applied changes. They are still there when you open the file again.

### Start without a file

Click **원형** (template) and pick a pattern by its drawing. The app comes with 11 templates, and you can add the DXF files you use often.

### What the app can change

| Part | Change |
|---|---|
| Length | Lengthen or shorten the body, sleeves and trousers |
| Armhole | Adjust the depth or the girth |
| Body and sleeve width | Adjust each piece or the whole finished girth |
| Shoulder | Raise or lower the slope, move the seam forward or back |
| Front and back balance | Adjust the length above the bust on the front or the back |
| Sleeve cap | Raise or lower the height |
| Neck and collar | Narrow the neck, raise the front neck, match the collar to the neckline |

One solution can combine two to four of these changes. What is possible depends on the drawing, so the app tries each change first and tells the AI only about the ones that work. The AI answers other questions in writing.

## Getting started

### Requirements

- A Mac with Apple silicon
- Node.js (tested with version 26)
- One of these AI connections:
  - Antigravity CLI (`agy`), signed in. The app uses Gemini Helium.
  - Codex CLI, signed in. It is used automatically when Gemini is not available.
  - A Claude API key. Once you add it in the settings (`⌘,`), the app uses Claude.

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
2. Drag over the part you want to ask about, then write your question. You can also drop a file.
3. Click **수정안 보기** (show the change). Check the shape, measurements and seams.
4. Click **적용** (apply) next to the changed lines, or press `Enter`.
5. Press `⌘E` to save a new DXF.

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
- Shortening a sleeve can make its opening wider. The app tells you how much to adjust the cuff, but does not change the cuff itself.
- Seams of hoods, cuffs and waistbands are not checked automatically.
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
