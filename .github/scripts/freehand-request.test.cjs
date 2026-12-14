const { test } = require('node:test');
const assert = require('node:assert/strict');
const gate = require('./freehand-request.cjs');
const issue = { number: 12, state: 'open', body: 'Please @freehand fix this.' };
const payload = { action: 'opened', sender: { type: 'User' }, issue };
test('accepts issue mentions, labels, and new comment mentions', () => {
  assert.ok(gate.isFreehandRequest('issues', payload));
  assert.ok(gate.isFreehandRequest('issues', { ...payload, action: 'labeled', label: { name: 'freehand' } }));
  assert.ok(gate.isFreehandRequest('issue_comment', { ...payload, action: 'created', comment: { body: '@FreeHand please fix' } }));
});
test('rejects PRs, closed issues, bots, other labels, edits and near matches', () => {
  for (const change of [
    { issue: { ...issue, pull_request: {} } }, { issue: { ...issue, state: 'closed' } },
    { sender: { type: 'Bot' } }, { action: 'edited' },
    { issue: { ...issue, body: '@freehanded' } }, { issue: { ...issue, body: 'test@freehand.example' } },
    { action: 'labeled', label: { name: 'bug' } },
  ]) assert.equal(gate.isFreehandRequest('issues', { ...payload, ...change }), false);
});
test('rejects workflow-generated clarification comments to avoid a retry loop', () => {
  assert.equal(gate.isFreehandRequest('issue_comment', {
    ...payload,
    action: 'created',
    comment: { body: '<!-- freehand-generated -->\nReply with @freehand and your answer.' },
  }), false);
});
test('checks current actor permissions before allowing a request', async () => {
  for (const permission of ['read', 'triage', 'write', 'maintain', 'admin']) {
    const outputs = {};
    await gate({
      context: { eventName: 'issues', payload, repo: { owner: 'o', repo: 'r' }, actor: 'requester' },
      github: { rest: { repos: { getCollaboratorPermissionLevel: async args => {
        assert.equal(args.username, 'requester'); return { data: { permission } };
      } } } },
      core: { notice() {}, setOutput: (key, value) => { outputs[key] = value; } },
    });
    assert.equal(outputs.allowed, ['write', 'maintain', 'admin'].includes(permission) ? 'true' : undefined);
  }
});

const acknowledge = require('./freehand-acknowledge.cjs');
function notificationFixture(comment) {
  const calls = [];
  return {
    calls,
    context: { repo: { owner: 'o', repo: 'r' }, runId: 123, payload: { issue, ...(comment ? { comment } : {}) } },
    github: { rest: {
      reactions: {
        createForIssue: async args => calls.push(['issueReaction', args]),
        createForIssueComment: async args => calls.push(['commentReaction', args]),
      },
      issues: { createComment: async args => calls.push(['message', args]) },
    } },
    core: { warning: message => calls.push(['warning', message]) },
  };
}
test('acknowledges label/new-issue requests on the issue with a run link', async () => {
  const f = notificationFixture();
  await acknowledge(f);
  assert.deepEqual(f.calls[0], ['issueReaction', { owner: 'o', repo: 'r', issue_number: 12, content: 'eyes' }]);
  assert.equal(f.calls[1][0], 'message');
  assert.equal(f.calls[1][1].issue_number, 12);
  assert.match(f.calls[1][1].body, /👀 FreeHand is working on this issue/);
  assert.match(f.calls[1][1].body, /\/o\/r\/actions\/runs\/123/);
});
test('reacts to the triggering comment but posts the start message on the issue', async () => {
  const f = notificationFixture({ id: 45 });
  await acknowledge(f);
  assert.deepEqual(f.calls[0], ['commentReaction', { owner: 'o', repo: 'r', comment_id: 45, content: 'eyes' }]);
  assert.equal(f.calls[1][1].issue_number, 12);
});
test('still posts a start message when the reaction fails', async () => {
  const f = notificationFixture();
  f.github.rest.reactions.createForIssue = async () => { throw new Error('Forbidden'); };
  await acknowledge(f);
  assert.equal(f.calls[0][0], 'warning');
  assert.equal(f.calls[1][0], 'message');
});
test('notification failures warn rather than stop the agent', async () => {
  const f = notificationFixture();
  f.github.rest.issues.createComment = async () => { throw new Error('Unavailable'); };
  await assert.doesNotReject(() => acknowledge(f));
  assert.equal(f.calls[1][0], 'warning');
});

const { parseOutcome, inputComment } = require('./freehand-outcome.cjs');
test('classifies a final FreeHand input request', () => {
  assert.deepEqual(
    parseOutcome('I inspected the issue.\n\nFREEHAND_NEEDS_INPUT: Which API format should be supported?\n'),
    { status: 'needs-input', question: 'Which API format should be supported?' },
  );
});
test('does not mistake summaries or quoted marker text for an input request', () => {
  assert.deepEqual(parseOutcome('Implemented it. Tests pass.\n'), { status: 'complete' });
  assert.deepEqual(parseOutcome('FREEHAND_NEEDS_INPUT: sample marker\nThis is only documentation.\n'), { status: 'complete' });
  assert.deepEqual(parseOutcome('  FREEHAND_NEEDS_INPUT: not at end-of-line column\n'), { status: 'complete' });
});
test('input comments include the question and explain how to resume', () => {
  const body = inputComment('Which API format should be supported?');
  assert.match(body, /<!-- freehand-generated -->/);
  assert.match(body, /FreeHand needs your input/);
  assert.match(body, /Which API format should be supported\?/);
  assert.match(body, /`&#64;freehand` and your answer/);
  assert.match(body, /full discussion/);
});
