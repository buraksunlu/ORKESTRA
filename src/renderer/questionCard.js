'use strict';
// The card that answers Claude's multiple-choice question (the AskUserQuestion tool) outside the terminal, drawn
// the same in the window's pane (flow.js) and in the phone's chat (src/phone/chat.js): each question with its
// options as round buttons, or as boxes to tick when several may be picked, plus "Other" with a line for an
// answer of the user's own. Send gives { question text: [chosen labels, or the typed text] }, the form
// src/main/questions.js cleanAnswers takes. Uses translate (i18n.js).

// `questions`: [{ question, header, multiSelect, options: [{ label, description }] }] (questions.js).
// `onSend(picked)`; `extraButtons`: more buttons for the row under the questions (the window's "in the terminal").
function questionCard(questions, onSend, extraButtons = []) {
  const card = document.createElement('div');
  card.className = 'askq-card';
  const choices = questions.map(() => ({ labels: new Set(), otherOn: false, other: '' }));
  const send = document.createElement('button');
  send.className = 'askq-send';
  send.textContent = translate('Gönder');
  const refresh = () => {
    send.disabled = !questions.every((question, index) => answerOf(choices[index]).length > 0);
  };
  // Each card's inputs get names of their own, so two cards on one screen never share a group.
  const group = `askq-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  questions.forEach((question, index) => card.appendChild(questionBlock(question, choices[index], `${group}-${index}`, refresh)));
  send.onclick = () => {
    const picked = {};
    questions.forEach((question, index) => (picked[question.question] = answerOf(choices[index])));
    send.disabled = true;
    onSend(picked);
  };
  const buttons = document.createElement('div');
  buttons.className = 'askq-buttons';
  buttons.append(send, ...extraButtons);
  card.appendChild(buttons);
  refresh();
  return card;
}

// The chosen labels, and the typed text when "Other" is on.
function answerOf(choice) {
  const answer = [...choice.labels];
  if (choice.otherOn && choice.other.trim()) answer.push(choice.other.trim());
  return answer;
}

function questionBlock(question, choice, group, refresh) {
  const block = document.createElement('fieldset');
  block.className = 'askq-question';
  const title = document.createElement('legend');
  title.className = 'askq-title';
  if (question.header) {
    const header = document.createElement('span');
    header.className = 'askq-header';
    header.textContent = question.header;
    title.appendChild(header);
  }
  title.appendChild(document.createTextNode(question.question));
  block.appendChild(title);
  if (question.multiSelect) block.appendChild(textLine('askq-hint', translate('Birden çok seçebilirsin.')));
  const type = question.multiSelect ? 'checkbox' : 'radio';
  const otherField = otherInput(choice, refresh);
  for (const option of question.options) {
    const input = choiceInput(type, group);
    input.onchange = () => {
      if (!question.multiSelect) clearChoice(choice, otherField);
      if (input.checked) choice.labels.add(option.label);
      else choice.labels.delete(option.label);
      refresh();
    };
    block.appendChild(optionRow(input, option.label, option.description));
  }
  block.appendChild(otherRow(type, group, question.multiSelect, choice, otherField, refresh));
  return block;
}

// One answer only: picking an option clears the rest, "Other" and its text included.
function clearChoice(choice, otherField) {
  choice.labels.clear();
  choice.otherOn = false;
  otherField.closest('.askq-option').querySelector('input').checked = false;
}

function otherRow(type, group, multiSelect, choice, otherField, refresh) {
  const input = choiceInput(type, group);
  input.onchange = () => {
    if (!multiSelect) choice.labels.clear();
    choice.otherOn = input.checked;
    if (input.checked) otherField.focus();
    refresh();
  };
  const row = optionRow(input, translate('Diğer'), null);
  row.appendChild(otherField);
  return row;
}

// Typing here turns "Other" on, as a tap on its button would.
function otherInput(choice, refresh) {
  const field = document.createElement('input');
  field.className = 'askq-other';
  field.placeholder = translate('Kendi cevabını yaz');
  field.oninput = () => {
    choice.other = field.value;
    const button = field.closest('.askq-option').querySelector('input');
    if (field.value.trim() && !button.checked) {
      button.checked = true;
      button.dispatchEvent(new Event('change'));
    }
    refresh();
  };
  return field;
}

function choiceInput(type, group) {
  const input = document.createElement('input');
  input.type = type;
  input.name = group;
  return input;
}

function optionRow(input, label, description) {
  const row = document.createElement('label');
  row.className = 'askq-option';
  const text = document.createElement('span');
  text.className = 'askq-option-text';
  text.appendChild(textLine('askq-label', label));
  if (description) text.appendChild(textLine('askq-description', description));
  row.append(input, text);
  return row;
}

function textLine(className, text) {
  const line = document.createElement('span');
  line.className = className;
  line.textContent = text;
  return line;
}
