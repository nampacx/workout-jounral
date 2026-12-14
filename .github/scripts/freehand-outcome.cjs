const fs = require('node:fs');

const NEEDS_INPUT = /^FREEHAND_NEEDS_INPUT:\s*(\S(?:.*\S)?)\s*$/;

function parseOutcome(text) {
  const lines = String(text).split(/\r?\n/);
  while (lines.length && lines.at(-1).trim() === '') lines.pop();
  const match = lines.at(-1)?.match(NEEDS_INPUT);
  return match
    ? { status: 'needs-input', question: match[1] }
    : { status: 'complete' };
}

function inputComment(question) {
  return [
    '<!-- freehand-generated -->',
    'FreeHand needs your input before it can continue:',
    '',
    `> ${question}`,
    '',
    'Reply in a new issue comment with `&#64;freehand` and your answer. The new run will read the full discussion and continue from the default branch.',
  ].join('\n');
}

if (require.main === module) {
  const [command, file] = process.argv.slice(2);
  if (!['status', 'comment'].includes(command) || !file) {
    console.error('Usage: freehand-outcome.cjs <status|comment> <summary-file>');
    process.exit(2);
  }
  const outcome = parseOutcome(fs.readFileSync(file, 'utf8'));
  if (command === 'status') process.stdout.write(outcome.status);
  else if (outcome.status === 'needs-input') process.stdout.write(inputComment(outcome.question));
  else process.exit(1);
}

module.exports = { parseOutcome, inputComment };
