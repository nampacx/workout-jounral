// Run only explicit issue requests, never pull requests or edited comments.
function isFreehandRequest(eventName, payload) {
  const issue = payload.issue;
  if (!issue || issue.pull_request || issue.state !== 'open' || payload.sender?.type !== 'User') return false;
  if (eventName === 'issues' && payload.action === 'labeled') return payload.label?.name === 'freehand';
  const text = eventName === 'issues' && payload.action === 'opened' ? issue.body
    : eventName === 'issue_comment' && payload.action === 'created' ? payload.comment?.body : null;
  if (typeof text !== 'string' || text.includes('<!-- freehand-generated -->')) return false;
  return /(^|\s)@freehand\b/i.test(text);
}

module.exports = async ({ github, context, core }) => {
  if (!isFreehandRequest(context.eventName, context.payload)) return;
  // Check the trigger actor's CURRENT access, not the issue author's association.
  const { data } = await github.rest.repos.getCollaboratorPermissionLevel({
    ...context.repo, username: context.actor,
  });
  if (!['admin', 'maintain', 'write'].includes(data.permission)) {
    core.notice('FreeHand requests require repository write access.');
    return;
  }
  core.setOutput('allowed', 'true');
};
module.exports.isFreehandRequest = isFreehandRequest;
