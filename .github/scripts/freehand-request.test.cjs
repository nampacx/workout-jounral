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
