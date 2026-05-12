# Content Creator Editor

A simple Next.js + Tailwind content editor for educational creators. It supports:

- Vietnamese text input in every editor field
- Inline LaTeX with `$...$`
- Display LaTeX with `$$...$$`, `\(...\)`, or `\[...\]`
- Cursor-based block insertion inside the main document
- Colored blocks:
  - Animation Block: light yellow
  - Interactive Block: light blue
  - Definition: light green
  - Question / Answer: light red
  - Illustration: light gray
- Image attachments for every block input
- Separate question and answer inputs for Q/A blocks
- Delete controls for blocks
- Live textbook preview with rendered math

## Requirements

- Node.js 20.9 or newer

## Run locally

```bash
npm install
npm run dev
```

Then open:

```bash
http://localhost:3000
```

## How to use

1. Type lesson content in a paragraph textarea.
2. Put your cursor where you want a block to appear.
3. Click a toolbar block button.
4. The block is inserted at the cursor position and the original paragraph is split around it.
5. Type descriptions, questions, answers, and attach images as needed.
6. Use the live preview panel to check Vietnamese text and LaTeX rendering.

## LaTeX examples

Inline math:

```text
Định lý nổi tiếng: $E = mc^2$.
```

Display math:

```text
$$x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$$
```

Vietnamese text outside math renders normally. For Vietnamese text inside math mode, use LaTeX text helpers such as `\text{...}` when needed.
