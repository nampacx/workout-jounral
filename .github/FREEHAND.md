# 🤝 FreeHand issue assistant

This repository doubles as a place to experiment with [FreeHand](https://microsoft.github.io/FreeHand/) in a real project. The goal is to learn where agent-assisted development is useful while keeping the workout tracker practical, inexpensive, and simple enough for others to deploy.

[`.github/workflows/freehand.yml`](workflows/freehand.yml) runs FreeHand headlessly and connects it to GitHub through FreeHand's experimental GitHub Copilot provider. A trusted request can result in a **draft pull request** or a clarification comment. The workflow never merges changes automatically.

> [!IMPORTANT]
> Review every generated change and its tests. Also review the [security considerations](#-security-considerations) before enabling the workflow.

## How the experiment works

The workflow:

1. Checks out the repository's default branch.
2. Reads the triggering issue and its comments.
3. Runs FreeHand with a 30-minute application timeout in a 45-minute job.
4. Publishes a new `freehand/*` branch and draft pull request when there are changes.
5. Posts the result back to the issue. If information is missing, it asks a structured clarification question instead of opening a pull request.

Each authorized request starts from the default branch. It does not resume an earlier pull request or carry a previous runner's working tree forward.

## 🪄 Request work from FreeHand

A collaborator with **write**, **maintain**, or **admin** access can request work with an exact `@freehand` mention in either a newly opened issue body or a new issue comment such as `@freehand fix this and add tests`. To try again, post another mention in a new comment. Labels cannot trigger the workflow.

The workflow ignores:

- Label events
- Edited comments
- Pull requests
- Bot comments
- Closed issues
- Requests from users without the required repository role

After accepting a request, the workflow adds a 👀 reaction and posts a run link. The eventual comment reports a draft pull request, no change, or failure. Reactions and these outcome comments are informative; they are not a substitute for checking the Actions run and generated PR.

Requests for one issue share an Actions concurrency group. A newer queued request can replace an older pending run.

## 🔑 Set up FreeHand

### 1. Create a fine-grained personal access token

Open the [fine-grained personal access token page](https://github.com/settings/personal-access-tokens/new) while signed in to the personal GitHub account that has an active Copilot subscription.

Configure the token as follows:

1. Set a short, useful description such as `Workout Journal FreeHand`.
2. Select the **personal account** as the resource owner. For a repository owned by that account, the token below can both call Copilot and publish the generated branch and pull request.
3. Select the workout journal repository only—not “All repositories.”
4. Set an explicit expiration date. Use the shortest practical lifetime and plan to rotate it.
5. Under **Repository permissions**, grant:
   - **Contents:** Read and write
   - **Issues:** Read and write
   - **Pull requests:** Read and write
   - **Metadata:** Read-only (GitHub adds this automatically)
6. Under **Account permissions**, grant **Copilot Requests: read**. It may be displayed as **Copilot Requests (legacy)**.
7. Do **not** grant Actions or Workflows write access.
8. Generate the token and copy its `github_pat_…` value immediately.

Organization-owned repositories need special handling: GitHub does not expose the Copilot Requests account permission on an organization-owned fine-grained PAT. Use a separate personal Copilot PAT and a separate organization-scoped publishing PAT, then adapt the workflow for those credentials.

Organization approval, Copilot CLI policy, model availability, and SSO authorization may also be required. See:

- [Copilot SDK authentication](https://github.com/github/copilot-sdk/blob/main/docs/auth/authenticate.md)
- [FreeHand's Copilot guide](https://github.com/microsoft/FreeHand/blob/main/docs/copilot.md)

### 2. Store the token in Actions

In this repository, open:

**Settings → Secrets and variables → Actions → New repository secret**

Create a secret named:

```text
FREEHAND_PAT
```

Paste the fine-grained PAT as its value. This workflow uses the PAT for both Copilot and GitHub publishing; the built-in `GITHUB_TOKEN` is not sufficient here. Never place the token in a workflow, issue, local settings file, or committed file.

### 3. Configure the repository

1. Optionally create an Actions variable named `FREEHAND_MODEL` and set it to an available Copilot model ID. If it is absent, Copilot uses `auto`.
2. Ensure the PAT owner can push branches and create pull requests.
3. Ensure branch rules allow `freehand/*` branch creation. Do not grant a bypass of the default branch protection.
4. Merge the workflow into the default branch.

Copilot usage is subject to the PAT owner's model access, quota, and billing.

### 4. Verify the trigger script

Run the request parser tests locally:

```bash
node --test .github/scripts/freehand-request.test.cjs
```

Then open a small, trusted test issue and request a documentation-only change. Check both the Actions run and the resulting draft pull request before trying broader work.

## 💬 Provide clarification

If essential information is missing, FreeHand returns a structured input request. The workflow posts that question on the issue instead of opening a pull request.

Reply in a **new issue comment** that contains `@freehand` and the answer. The reply must also be written by a user with current write, maintain, or admin repository access. A fresh run receives the issue plus all comments, including the clarification. Changes from the earlier runner are not published and do not carry over.

## ⏱️ Review the outcome

- Inspect the issue comment and Actions run for failures.
- Read the draft pull request summary and full diff.
- Run or inspect CI; CI runs on the PAT-authored branch and PR subject to repository settings.
- Treat output as untrusted until it has passed tests and human review.
- If a run is slow, remember that the job has a 45-minute limit. Integration-heavy requests may exceed it.

## 🛡️ Security considerations

FreeHand executes model-selected shell commands **without a sandbox or approval step** and receives the PAT needed for Copilot and publishing.

FreeHand filters secret-like environment variables from its shell subprocesses, but filtering is not a security boundary. Code running as the same user may still gain access to the token, runner, network, repository, and issue content. A malicious issue, comment, dependency, or repository file can attempt prompt injection or credential exfiltration.

Use the workflow only with these precautions:

- Trigger it only for issues and discussions you trust.
- Keep the workflow trigger restricted to users with current write, maintain, or admin repository access.
- Give the dedicated token only the permissions described above.
- Use a short expiration and rotate or revoke the PAT if exposure is suspected.
- Review prompts, Actions logs, generated branches, dependencies, and every pull request.
- Do not treat trigger authorization, prompting rules, secret masking, or the `.github`-change check as an isolation boundary.

The hosted runner is disposable, but that does not protect credentials while a job is executing. Do not enable this workflow for untrusted public issue content without stronger isolation and approval controls.
