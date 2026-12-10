'use strict';
// Claude's multiple-choice questions (the AskUserQuestion tool), answered from Podium's own card, on the phone or
// in the window, instead of Claude Code's terminal dialog. The hook script (claudeEnv.js) holds the question and
// waits for a file named after its event; this module writes that file. Its text is Claude Code's documented
// PreToolUse answer: the question's input echoed back with an `answers` object added. An empty file lets the hook
// go without an answer, and Claude Code opens its own dialog in the terminal.
const fs = require('fs');
const path = require('path');
const { translate } = require('../shared/i18n');

const MAX_ANSWER_LENGTH = 2000;
// The first part of an inbox file's name, which the hook makes: <unix-ms>_<pid>_<random> (inbox.js).
const STAMP = /^\d+_\d+_\d+$/;

// The questions as the window and the phone draw them; anything else in the tool's input stays out.
function questionsForScreen(toolInput) {
  const questions = toolInput && Array.isArray(toolInput.questions) ? toolInput.questions : [];
  return questions
    .filter((question) => question && typeof question.question === 'string')
    .map((question) => ({
      question: question.question,
      header: typeof question.header === 'string' ? question.header : '',
      multiSelect: !!question.multiSelect,
      options: optionsForScreen(question.options),
    }));
}

function optionsForScreen(options) {
  if (!Array.isArray(options)) return [];
  return options
    .filter((option) => option && typeof option.label === 'string')
    .map((option) => ({ label: option.label, description: typeof option.description === 'string' ? option.description : '' }));
}

// `picked` maps each question's text to what was chosen: option labels, or one text of the user's own ("Other").
// Gives { answers } in Claude Code's form (question text → the answer; several labels joined with ", "), or
// { error } in words for the user.
function cleanAnswers(questions, picked) {
  const answers = {};
  for (const question of questions) {
    const chosen = picked && Array.isArray(picked[question.question]) ? picked[question.question] : [];
    const texts = chosen.map((text) => String(text).trim()).filter(Boolean);
    if (texts.length === 0) return { error: translate('Her soruya bir cevap seç.') };
    if (!question.multiSelect && texts.length > 1) return { error: translate('Bu soruya tek cevap verilir.') };
    const answer = texts.join(', ');
    if (answer.length > MAX_ANSWER_LENGTH) return { error: translate('Cevap çok uzun.') };
    answers[question.question] = answer;
  }
  return { answers };
}

// What the hook prints for Claude Code: allow the question, with the answers in its input.
function hookAnswer(toolInput, answers) {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      updatedInput: { ...toolInput, answers },
    },
  });
}

// Written whole under another name first, so the waiting hook never reads half a file. The dot keeps the inbox
// from taking it for an event.
function writeAnswer(inboxDir, stamp, text) {
  if (!STAMP.test(String(stamp))) throw new Error(`not a hook stamp: ${stamp}`);
  const file = path.join(inboxDir, `.answer-${stamp}.json`);
  fs.writeFileSync(`${file}.part`, text);
  fs.renameSync(`${file}.part`, file);
}

module.exports = { questionsForScreen, cleanAnswers, hookAnswer, writeAnswer };
