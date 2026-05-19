# MCQ Sheet Sense

Static browser app for turning pasted Excel multiple-choice question rows into a clean rendered review view.

## Use It Locally

Open `index.html` in a browser, paste rows from Excel, and click `Parse`.

Expected spreadsheet shape:

```text
Question | A | B | C | D | Correct Answer | Explanation
```

The parser also accepts common variations such as `Option A`, `Choice B`, `Answer`, `Key`, and answer values like `B`, `Option B`, or the exact correct answer text.

## GitHub Pages

1. Push this folder to a GitHub repository.
2. In GitHub, open `Settings > Pages`.
3. Choose `Deploy from a branch`.
4. Select the branch and root folder containing `index.html`.

No build step is required.

## OpenAI API Key

This is intentionally static, so each visitor supplies their own OpenAI API key in the browser. The key is stored in `localStorage` for this site origin and can be removed with `Forget key`.

When `Use OpenAI API` is enabled, the page calls the OpenAI Responses API directly from the browser with structured JSON output. If the request fails or no key is saved, the built-in smart parser runs instead.

Do not commit an API key into this repository. For public GitHub Pages hosting, only type the key into the running page on a browser you trust.
