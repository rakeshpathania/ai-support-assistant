# Deploying apps

## Deploying from Git

Connect a GitHub or GitLab repository from the app's Deploy tab. Every push to the selected branch starts a new deployment. Builds use the Dockerfile in the repository root if there is one, and otherwise detect Node.js, Python, Go or Ruby automatically.

## Failed builds

If a build fails, open the deployment and read the build log. The most common cause is a missing start command. Error code BLD-104 means the build ran out of memory; Pro and Business plans can raise the build memory to 4 GB in the app's settings.

## Rollbacks

Every successful deployment is kept for 30 days. To roll back, open Deployments, pick an earlier deployment and choose Redeploy. A rollback does not change your database.

## Environment variables

Set environment variables under the app's Settings > Environment. Changing a variable restarts the app. Secret values are encrypted at rest and are never shown again after saving.
