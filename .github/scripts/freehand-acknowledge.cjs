// Called only after the workflow has authorized the requester's write access.
module.exports = async ({ github, context, core }) => {
  const target = context.payload.comment
    ? { method: 'createForIssueComment', params: { comment_id: context.payload.comment.id } }
    : { method: 'createForIssue', params: { issue_number: context.payload.issue.number } };
  try {
    await github.rest.reactions[target.method]({ ...context.repo, ...target.params, content: 'eyes' });
  } catch (error) {
    core.warning(`Could not add FreeHand's eyes reaction: ${error.message}`);
  }
  const runUrl = `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`;
  try {
    await github.rest.issues.createComment({
      ...context.repo,
      issue_number: context.payload.issue.number,
      body: `👀 FreeHand is working on this issue. I'll post a draft PR here when it's ready, or report if I can't finish.\n\n[Follow the workflow run](${runUrl}).`,
    });
  } catch (error) {
    // Notification problems should not prevent the agent from doing the work.
    core.warning(`Could not post FreeHand's start message: ${error.message}`);
  }
};
