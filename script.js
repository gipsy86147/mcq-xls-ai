const els = {
  input: document.querySelector("#sheetInput"),
  parseButton: document.querySelector("#parseButton"),
  sampleButton: document.querySelector("#sampleButton"),
  clearButton: document.querySelector("#clearButton"),
  privacyBadge: document.querySelector("#privacyBadge"),
  showAnswers: document.querySelector("#showAnswersToggle"),
  aiAssist: document.querySelector("#aiAssistToggle"),
  apiKey: document.querySelector("#apiKeyInput"),
  apiKeyState: document.querySelector("#apiKeyState"),
  saveKey: document.querySelector("#saveKeyButton"),
  forgetKey: document.querySelector("#forgetKeyButton"),
  model: document.querySelector("#modelInput"),
  search: document.querySelector("#searchInput"),
  qualityFilter: document.querySelector("#qualityFilter"),
  questionCount: document.querySelector("#questionCount"),
  choiceCount: document.querySelector("#choiceCount"),
  warningCount: document.querySelector("#warningCount"),
  status: document.querySelector("#statusMessage"),
  warnings: document.querySelector("#warnings"),
  results: document.querySelector("#results"),
  copyJson: document.querySelector("#copyJsonButton"),
  downloadHtml: document.querySelector("#downloadHtmlButton"),
};

const STORAGE_KEYS = {
  apiKey: "mcqSheetSense.openaiApiKey",
  model: "mcqSheetSense.openaiModel",
};
const DEFAULT_MODEL = "gpt-5-mini";
const sampleSheet = `Question\tA\tB\tC\tD\tCorrect Answer\tExplanation
Which port does HTTPS use?\t80\t443\t22\t25\tB\tHTTPS defaults to TCP port 443.
What does CPU stand for?\tCentral Process Unit\tCentral Processing Unit\tComputer Personal Unit\tControl Processing Utility\tCentral Processing Unit\tThe standard expansion is Central Processing Unit.
Which SQL keyword filters grouped rows?\tWHERE\tGROUP BY\tHAVING\tORDER BY\tC\tHAVING is applied after grouping.
Which values are JavaScript falsy?\t0\tEmpty string\tfalse\tAll of the above\tD\tEach listed value is falsy in JavaScript.`;

const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
let currentQuestions = [];
let currentWarnings = [];

els.sampleButton.addEventListener("click", () => {
  els.input.value = sampleSheet;
  parseAndRender();
});

els.clearButton.addEventListener("click", () => {
  els.input.value = "";
  currentQuestions = [];
  currentWarnings = [];
  render();
  setStatus("Paste spreadsheet rows to begin.", false);
});

els.parseButton.addEventListener("click", parseAndRender);
els.showAnswers.addEventListener("change", render);
els.search.addEventListener("input", render);
els.qualityFilter.addEventListener("change", render);
els.copyJson.addEventListener("click", copyJson);
els.downloadHtml.addEventListener("click", downloadHtml);
els.saveKey.addEventListener("click", saveApiSettings);
els.forgetKey.addEventListener("click", forgetApiKey);
els.model.addEventListener("change", saveModel);

els.input.addEventListener("paste", () => {
  window.setTimeout(parseAndRender, 80);
});

loadApiSettings();

async function parseAndRender() {
  const raw = els.input.value.trim();

  if (!raw) {
    currentQuestions = [];
    currentWarnings = [];
    render();
    setStatus("Paste spreadsheet rows to begin.", false);
    return;
  }

  setStatus("Reading pasted spreadsheet content...", false);
  currentWarnings = [];

  if (els.aiAssist.checked) {
    const aiResult = await parseWithOpenAI(raw);
    if (aiResult.ok) {
      currentQuestions = normalizeQuestions(aiResult.questions);
      currentWarnings = auditQuestions(currentQuestions);
      render();
      setStatus("Parsed with OpenAI.", currentWarnings.length > 0);
      return;
    }
    currentWarnings = [aiResult.message];
  }

  const result = parseSpreadsheet(raw);
  currentQuestions = result.questions;
  currentWarnings = [...currentWarnings, ...result.warnings, ...auditQuestions(result.questions)];
  render();

  if (currentQuestions.length === 0) {
    setStatus("No questions found. Try including a question column and answer column.", true);
  } else if (currentWarnings.length > 0) {
    setStatus("Parsed with items to review.", true);
  } else {
    setStatus("Parsed cleanly.", false);
  }
}

function loadApiSettings() {
  const savedKey = localStorage.getItem(STORAGE_KEYS.apiKey) || "";
  const savedModel = localStorage.getItem(STORAGE_KEYS.model) || DEFAULT_MODEL;

  els.apiKey.value = savedKey;
  els.model.value = savedModel;
  updateApiKeyState();
}

function saveApiSettings() {
  const key = els.apiKey.value.trim();
  saveModel();

  if (!key) {
    localStorage.removeItem(STORAGE_KEYS.apiKey);
    updateApiKeyState();
    setStatus("OpenAI API key removed.", false);
    return;
  }

  localStorage.setItem(STORAGE_KEYS.apiKey, key);
  updateApiKeyState();
  setStatus("OpenAI API key saved in this browser.", false);
}

function saveModel() {
  const model = (els.model.value || DEFAULT_MODEL).trim();
  els.model.value = model;
  localStorage.setItem(STORAGE_KEYS.model, model);
}

function forgetApiKey() {
  els.apiKey.value = "";
  localStorage.removeItem(STORAGE_KEYS.apiKey);
  updateApiKeyState();
  setStatus("OpenAI API key removed from this browser.", false);
}

function getSavedApiKey() {
  return els.apiKey.value.trim() || localStorage.getItem(STORAGE_KEYS.apiKey) || "";
}

function updateApiKeyState() {
  const hasKey = Boolean(getSavedApiKey());
  els.apiKeyState.textContent = hasKey ? "Saved" : "No key";
  els.apiKeyState.classList.toggle("saved", hasKey);
  els.privacyBadge.textContent = hasKey ? "OpenAI optional" : "Browser only";
}

function parseSpreadsheet(raw) {
  const rows = parseDelimitedRows(raw);
  const nonEmptyRows = rows.filter((row) => row.some(Boolean));

  if (nonEmptyRows.length === 0) {
    return { questions: [], warnings: ["The pasted content is empty."] };
  }

  const tableResult = parseTable(nonEmptyRows);
  if (tableResult.questions.length > 0) {
    return tableResult;
  }

  return parseQuestionBlocks(raw);
}

function parseDelimitedRows(raw) {
  const delimiter = chooseDelimiter(raw);
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => parseLine(line, delimiter).map(cleanCell));
}

function chooseDelimiter(raw) {
  const firstLines = raw.split(/\r\n?|\n/).slice(0, 8).join("\n");
  const tabs = (firstLines.match(/\t/g) || []).length;
  const commas = (firstLines.match(/,/g) || []).length;
  const semicolons = (firstLines.match(/;/g) || []).length;

  if (tabs >= commas && tabs >= semicolons && tabs > 0) return "\t";
  if (semicolons > commas) return ";";
  return ",";
}

function parseLine(line, delimiter) {
  if (delimiter === "\t") return line.split("\t");

  const cells = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      quoted = !quoted;
      continue;
    }

    if (char === delimiter && !quoted) {
      cells.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current);
  return cells;
}

function parseTable(rows) {
  const warnings = [];
  const headerScore = scoreHeader(rows[0]);
  const hasHeader = headerScore >= 2;
  const headers = hasHeader ? rows[0] : [];
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const map = hasHeader ? buildHeaderMap(headers) : null;
  const questions = [];

  dataRows.forEach((row, rowIndex) => {
    const question = hasHeader ? cellAt(row, map.question) : inferQuestionCell(row);
    const optionCells = hasHeader ? optionCellsFromHeader(row, map) : inferOptionCells(row);
    const answerCell = hasHeader ? cellAt(row, map.answer) : inferAnswerCell(row);
    const explanation = hasHeader ? cellAt(row, map.explanation) : "";

    if (!question && optionCells.length === 0) return;

    const choices = optionCells
      .map((text, index) => ({ label: letters[index], text }))
      .filter((choice) => choice.text);

    const correctLabels = resolveCorrectLabels(answerCell, choices);
    const sourceRow = hasHeader ? rowIndex + 2 : rowIndex + 1;

    if (!question) warnings.push(`Row ${sourceRow}: missing question text.`);
    if (choices.length < 2) warnings.push(`Row ${sourceRow}: fewer than two answer choices found.`);
    if (!answerCell) warnings.push(`Row ${sourceRow}: missing correct answer.`);

    questions.push({
      id: `q-${questions.length + 1}`,
      question,
      choices,
      correctLabels,
      explanation,
      source: `Row ${sourceRow}`,
      rawAnswer: answerCell,
    });
  });

  return { questions: normalizeQuestions(questions), warnings };
}

function scoreHeader(row) {
  return row.reduce((score, cell) => {
    const key = normalizeKey(cell);
    if (isQuestionHeader(key)) return score + 1;
    if (isAnswerHeader(key)) return score + 1;
    if (isOptionHeader(key)) return score + 1;
    if (isExplanationHeader(key)) return score + 1;
    return score;
  }, 0);
}

function buildHeaderMap(headers) {
  const map = {
    question: -1,
    answer: -1,
    explanation: -1,
    optionIndexes: [],
  };

  headers.forEach((header, index) => {
    const key = normalizeKey(header);

    if (map.question === -1 && isQuestionHeader(key)) {
      map.question = index;
      return;
    }

    if (map.answer === -1 && isAnswerHeader(key)) {
      map.answer = index;
      return;
    }

    if (map.explanation === -1 && isExplanationHeader(key)) {
      map.explanation = index;
      return;
    }

    if (isOptionHeader(key)) {
      map.optionIndexes.push(index);
    }
  });

  if (map.optionIndexes.length === 0) {
    headers.forEach((header, index) => {
      if (![map.question, map.answer, map.explanation].includes(index)) {
        map.optionIndexes.push(index);
      }
    });
  }

  return map;
}

function optionCellsFromHeader(row, map) {
  return map.optionIndexes.map((index) => cellAt(row, index));
}

function inferQuestionCell(row) {
  const cells = row.filter(Boolean);
  if (cells.length === 0) return "";
  if (cells.length > 2 && looksLikeNumbering(cells[0])) return cells[1] || "";
  return cells[0] || "";
}

function inferOptionCells(row) {
  const cells = row.filter(Boolean);
  const start = cells.length > 2 && looksLikeNumbering(cells[0]) ? 2 : 1;
  const end = cells.length > start + 1 ? cells.length - 1 : cells.length;
  return cells.slice(start, end);
}

function inferAnswerCell(row) {
  const cells = row.filter(Boolean);
  return cells.length > 2 ? cells[cells.length - 1] : "";
}

function parseQuestionBlocks(raw) {
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(cleanCell)
    .filter(Boolean);
  const questions = [];
  const warnings = [];
  let current = null;

  lines.forEach((line) => {
    const questionMatch = line.match(/^(?:q(?:uestion)?\.?\s*\d*[:.)-]?\s*)?(.+\?)$/i);
    const optionMatch = line.match(/^([A-H]|[1-8])[\s.)-]+(.+)$/i);
    const answerMatch = line.match(/^(?:correct\s*)?(?:answer|ans|key|solution)\s*[:.)-]\s*(.+)$/i);
    const explanationMatch = line.match(/^(?:explanation|why|rationale)\s*[:.)-]\s*(.+)$/i);

    if (questionMatch && !optionMatch && !answerMatch) {
      if (current) questions.push(current);
      current = {
        id: `q-${questions.length + 1}`,
        question: cleanCell(questionMatch[1]),
        choices: [],
        correctLabels: [],
        explanation: "",
        source: `Block ${questions.length + 1}`,
        rawAnswer: "",
      };
      return;
    }

    if (!current) {
      current = {
        id: `q-${questions.length + 1}`,
        question: line,
        choices: [],
        correctLabels: [],
        explanation: "",
        source: `Block ${questions.length + 1}`,
        rawAnswer: "",
      };
      return;
    }

    if (optionMatch) {
      const label = /^[1-8]$/.test(optionMatch[1])
        ? letters[Number(optionMatch[1]) - 1]
        : optionMatch[1].toUpperCase();
      current.choices.push({ label, text: cleanCell(optionMatch[2]) });
      return;
    }

    if (answerMatch) {
      current.rawAnswer = cleanCell(answerMatch[1]);
      return;
    }

    if (explanationMatch) {
      current.explanation = cleanCell(explanationMatch[1]);
      return;
    }

    current.question = `${current.question} ${line}`.trim();
  });

  if (current) questions.push(current);

  questions.forEach((question, index) => {
    question.correctLabels = resolveCorrectLabels(question.rawAnswer, question.choices);
    if (!question.correctLabels.length) warnings.push(`Block ${index + 1}: correct answer could not be matched.`);
  });

  return { questions: normalizeQuestions(questions), warnings };
}

function normalizeQuestions(questions) {
  return questions
    .map((question, index) => {
      const choices = (question.choices || [])
        .map((choice, choiceIndex) => ({
          label: cleanCell(choice.label || letters[choiceIndex]),
          text: cleanCell(choice.text || ""),
        }))
        .filter((choice) => choice.text);

      return {
        id: question.id || `q-${index + 1}`,
        question: cleanCell(question.question || ""),
        choices,
        correctLabels: [...new Set((question.correctLabels || []).map((label) => label.toUpperCase()))],
        explanation: cleanCell(question.explanation || ""),
        source: question.source || `Item ${index + 1}`,
        rawAnswer: cleanCell(question.rawAnswer || ""),
      };
    })
    .filter((question) => question.question || question.choices.length > 0);
}

function auditQuestions(questions) {
  const warnings = [];

  questions.forEach((question, index) => {
    const labelSet = new Set(question.choices.map((choice) => choice.label));
    const missingLabels = question.correctLabels.filter((label) => !labelSet.has(label));

    if (!question.question) warnings.push(`Question ${index + 1}: missing question text.`);
    if (question.choices.length < 2) warnings.push(`Question ${index + 1}: needs at least two choices.`);
    if (question.correctLabels.length === 0) warnings.push(`Question ${index + 1}: correct answer was not detected.`);
    if (missingLabels.length > 0) {
      warnings.push(`Question ${index + 1}: answer ${missingLabels.join(", ")} does not match a choice.`);
    }
  });

  return [...new Set(warnings)];
}

function resolveCorrectLabels(answerCell, choices) {
  const answer = cleanCell(answerCell);
  if (!answer) return [];

  const parts = answer
    .split(/\s*(?:,|;|\||\/|\band\b)\s*/i)
    .map(cleanCell)
    .filter(Boolean);
  const matches = [];

  parts.forEach((part) => {
    const normalized = normalizeComparable(part);
    const labelMatch = part.match(/^(?:option|choice)?\s*([A-Z]|[1-9])(?:\s*[.)-]|$)/i);

    if (labelMatch) {
      const rawLabel = labelMatch[1].toUpperCase();
      matches.push(/^\d$/.test(rawLabel) ? letters[Number(rawLabel) - 1] : rawLabel);
      return;
    }

    const exactChoice = choices.find((choice) => normalizeComparable(choice.text) === normalized);
    if (exactChoice) {
      matches.push(exactChoice.label);
      return;
    }

    const containsChoice = choices.find((choice) => {
      const choiceText = normalizeComparable(choice.text);
      return choiceText && (normalized.includes(choiceText) || choiceText.includes(normalized));
    });

    if (containsChoice) matches.push(containsChoice.label);
  });

  return [...new Set(matches.filter(Boolean))];
}

async function parseWithOpenAI(raw) {
  const apiKey = getSavedApiKey();
  const model = (els.model.value || DEFAULT_MODEL).trim();

  if (!apiKey) {
    return {
      ok: false,
      message: "OpenAI API key is missing, so the smart parser was used instead.",
    };
  }

  saveModel();

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        store: false,
        instructions:
          "You convert pasted spreadsheet content into multiple choice questions. Return JSON only through the supplied schema. Preserve the question text, all choices, correct labels, and explanation when present. If the correct answer is written as answer text, match it to the best choice label.",
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: `Parse this Excel or spreadsheet paste into MCQ JSON:\n\n${raw}`,
              },
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "mcq_sheet_parse",
            strict: true,
            schema: mcqSchema(),
          },
        },
        max_output_tokens: 12000,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMessage = data.error?.message || `${response.status} ${response.statusText}`;
      return {
        ok: false,
        message: `OpenAI parsing failed (${errorMessage}). The smart parser was used instead.`,
      };
    }

    const outputText = getOpenAIOutputText(data);
    const parsed = JSON.parse(extractJson(outputText));
    return {
      ok: true,
      questions: (parsed.questions || []).map((question, index) => ({
        ...question,
        source: `OpenAI item ${index + 1}`,
        rawAnswer: (question.correctLabels || []).join(", "),
      })),
    };
  } catch (error) {
    return {
      ok: false,
      message: `OpenAI parsing failed (${error.message}). The smart parser was used instead.`,
    };
  }
}

function mcqSchema() {
  return {
    type: "object",
    additionalProperties: false,
    required: ["questions"],
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["question", "choices", "correctLabels", "explanation"],
          properties: {
            question: { type: "string" },
            choices: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["label", "text"],
                properties: {
                  label: { type: "string" },
                  text: { type: "string" },
                },
              },
            },
            correctLabels: {
              type: "array",
              items: { type: "string" },
            },
            explanation: { type: "string" },
          },
        },
      },
    },
  };
}

function getOpenAIOutputText(data) {
  if (typeof data.output_text === "string") return data.output_text;

  return (data.output || [])
    .flatMap((item) => item.content || [])
    .map((content) => content.text || content.output_text || "")
    .join("")
    .trim();
}

function extractJson(text) {
  const trimmed = String(text).trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1) return trimmed;
  return trimmed.slice(firstBrace, lastBrace + 1);
}

function render() {
  const search = els.search.value.trim().toLowerCase();
  const filter = els.qualityFilter.value;
  const showAnswers = els.showAnswers.checked;

  const questions = currentQuestions.filter((question) => {
    const quality = questionIsReady(question) ? "ready" : "needs-review";
    const text = [
      question.question,
      question.rawAnswer,
      question.explanation,
      ...question.choices.map((choice) => choice.text),
    ]
      .join(" ")
      .toLowerCase();

    return (filter === "all" || filter === quality) && (!search || text.includes(search));
  });

  els.questionCount.textContent = String(currentQuestions.length);
  els.choiceCount.textContent = String(
    currentQuestions.reduce((total, question) => total + question.choices.length, 0)
  );
  els.warningCount.textContent = String(currentWarnings.length);
  els.copyJson.disabled = currentQuestions.length === 0;
  els.downloadHtml.disabled = currentQuestions.length === 0;

  renderWarnings();

  if (questions.length === 0) {
    els.results.className = "results empty-state";
    els.results.innerHTML = `<p>${currentQuestions.length ? "No questions match the current filter." : "Parsed questions will appear here as clean review cards."}</p>`;
    return;
  }

  els.results.className = "results";
  els.results.innerHTML = questions.map((question, index) => renderQuestion(question, index, showAnswers)).join("");
}

function renderQuestion(question, index, showAnswers) {
  const ready = questionIsReady(question);
  const correctSet = new Set(question.correctLabels);

  return `
    <article class="question-card">
      <div class="question-header">
        <span class="question-number">${index + 1}</span>
        <p class="question-text">${escapeHtml(question.question || "Untitled question")}</p>
        <span class="${ready ? "ready-pill" : "review-pill"}">${ready ? "Ready" : "Review"}</span>
      </div>
      <ol class="choice-list">
        ${question.choices
          .map((choice) => {
            const isCorrect = showAnswers && correctSet.has(choice.label);
            return `
              <li class="choice ${isCorrect ? "correct" : ""}">
                <span class="choice-label">${escapeHtml(choice.label)}</span>
                <span class="choice-text">${escapeHtml(choice.text)}</span>
              </li>
            `;
          })
          .join("")}
      </ol>
      <div class="meta-row">
        <span class="meta-chip">${escapeHtml(question.source)}</span>
        <span class="meta-chip">Answer: ${escapeHtml(showAnswers ? question.correctLabels.join(", ") || "Unknown" : "Hidden")}</span>
        ${question.rawAnswer ? `<span class="meta-chip">Raw: ${escapeHtml(question.rawAnswer)}</span>` : ""}
      </div>
      ${question.explanation ? `<p class="explanation">${escapeHtml(question.explanation)}</p>` : ""}
    </article>
  `;
}

function renderWarnings() {
  if (currentWarnings.length === 0) {
    els.warnings.hidden = true;
    els.warnings.innerHTML = "";
    return;
  }

  els.warnings.hidden = false;
  els.warnings.innerHTML = `
    <strong>Needs a quick look</strong>
    <ul>
      ${currentWarnings.slice(0, 12).map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}
      ${currentWarnings.length > 12 ? `<li>${currentWarnings.length - 12} more warnings hidden.</li>` : ""}
    </ul>
  `;
}

function questionIsReady(question) {
  return Boolean(question.question && question.choices.length >= 2 && question.correctLabels.length > 0);
}

async function copyJson() {
  const json = JSON.stringify({ questions: currentQuestions }, null, 2);
  await navigator.clipboard.writeText(json);
  setStatus("Copied parsed JSON to clipboard.", false);
}

function downloadHtml() {
  const html = buildStandaloneHtml(currentQuestions);
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "mcq-render.html";
  link.click();
  URL.revokeObjectURL(url);
}

function buildStandaloneHtml(questions) {
  const cards = questions
    .map(
      (question, index) => `
        <article>
          <h2>${index + 1}. ${escapeHtml(question.question)}</h2>
          <ol type="A">
            ${question.choices
              .map((choice) => `<li${question.correctLabels.includes(choice.label) ? ' class="correct"' : ""}>${escapeHtml(choice.text)}</li>`)
              .join("")}
          </ol>
          ${question.explanation ? `<p>${escapeHtml(question.explanation)}</p>` : ""}
        </article>`
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>MCQ Render</title>
<style>
body{font-family:system-ui,sans-serif;margin:32px;color:#18221f}
article{border:1px solid #d7ded9;border-radius:8px;padding:18px;margin:0 0 16px}
.correct{background:#e4f7ec;font-weight:700}
li{padding:6px 8px;border-radius:6px}
</style>
<h1>MCQ Render</h1>
${cards}
</html>`;
}

function setStatus(message, warning) {
  els.status.textContent = message;
  els.status.classList.toggle("warning", warning);
}

function cellAt(row, index) {
  return index >= 0 ? cleanCell(row[index]) : "";
}

function cleanCell(value) {
  return String(value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function normalizeKey(value) {
  return cleanCell(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeComparable(value) {
  return cleanCell(value)
    .toLowerCase()
    .replace(/^[a-z0-9][.)-]\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isQuestionHeader(key) {
  return ["question", "questions", "prompt", "stem", "questiontext", "text"].includes(key);
}

function isAnswerHeader(key) {
  return [
    "answer",
    "answers",
    "correct",
    "correctanswer",
    "correctanswers",
    "rightanswer",
    "solution",
    "key",
    "answerkey",
  ].includes(key);
}

function isExplanationHeader(key) {
  return ["explanation", "rationale", "reason", "why", "feedback"].includes(key);
}

function isOptionHeader(key) {
  if (/^(?:option|choice|answer)?[a-h]$/.test(key)) return true;
  if (/^(?:option|choice|answer)?[1-8]$/.test(key)) return true;
  if (/^(?:option|choice|answer)(?:one|two|three|four|five|six|seven|eight)$/.test(key)) return true;
  return false;
}

function looksLikeNumbering(value) {
  return /^\s*(?:\d+|q\d+)[.)-]?\s*$/i.test(value);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

render();
