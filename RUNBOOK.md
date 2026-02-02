# Slack Q&A Bot - Deployment Runbook

This runbook provides step-by-step instructions to deploy and test the Slack Q&A bot.

## Prerequisites Checklist

- [ ] Node >= 22 installed (`node --version`)
- [ ] npm >= 10 installed (`npm --version`)
- [ ] Slack workspace admin access (to create bot)
- [ ] Notion workspace access (to deploy Worker)

---

## Step 1: Install Dependencies

```shell
cd /path/to/spike-workers
npm install
```

**Expected output**: Dependencies installed successfully, including `@slack/web-api`

**Troubleshooting**: If you get permission errors, try clearing `node_modules` and `package-lock.json` first.

---

## Step 2: Create Slack Bot

### 2.1 Create the App

1. Go to https://api.slack.com/apps
2. Click "Create New App" → "From scratch"
3. Name: `Notion Q&A Bot` (or your preferred name)
4. Choose your workspace
5. Click "Create App"

### 2.2 Configure Bot Scopes

1. In the left sidebar, click "OAuth & Permissions"
2. Scroll to "Bot Token Scopes"
3. Click "Add an OAuth Scope" and add:
   - `channels:history` (read messages from public channels)
   - `chat:write` (post messages)

### 2.3 Install to Workspace

1. Scroll to top of "OAuth & Permissions" page
2. Click "Install to Workspace"
3. Review permissions and click "Allow"
4. **Copy the "Bot User OAuth Token"** (starts with `xoxb-`)
   - Store this securely - you'll need it in Step 4

---

## Step 3: Get Slack Channel ID

### Option A: From Browser URL

1. Open Slack in a web browser
2. Navigate to the channel you want to monitor
3. Look at the URL: `https://app.slack.com/client/T.../C01234ABCDE`
4. Copy the channel ID (the part starting with `C`, e.g., `C01234ABCDE`)

### Option B: From Channel Details

1. Right-click the channel in Slack
2. Select "View channel details"
3. Scroll to bottom → copy the Channel ID

### 3.1 Invite Bot to Channel

In the Slack channel, type:
```
/invite @Notion Q&A Bot
```

(Replace with your bot's actual name)

**Verify**: You should see a message that the bot joined the channel.

---

## Step 4: Deploy Worker to Notion

### 4.1 Deploy

```shell
npx workers deploy
```

**What happens**:
- Opens browser for Notion authentication
- Compiles TypeScript code
- Uploads bundle to Notion
- Registers the `slackQABot` capability

**Expected output**: "Successfully deployed" message with capability list

### 4.2 Set Secrets

```shell
npx workers secrets set SLACK_BOT_TOKEN="xoxb-your-token-from-step-2.3"
npx workers secrets set CHANNEL_ID="C01234ABCDE"
npx workers secrets set BOT_USER_ID="U01234ABCDE"
```

**Important**:
- Use the exact token from Step 2.3
- Use the exact channel ID from Step 3
- Get BOT_USER_ID from your Slack app settings (App ID or Bot User ID)
- Quotes are required if values contain spaces or special characters

**Note**: For local development, you can use the `.env` file instead.

**Verify secrets were set**:
```shell
npx workers secrets list
```

Should show:
```
SLACK_BOT_TOKEN
CHANNEL_ID
BOT_USER_ID
```

---

## Step 5: Connect Worker to Notion Pages

The bot needs permission to search your Notion pages.

### 5.1 Connect to Pages

1. Go to https://notion.so
2. Navigate to a page or database you want the bot to search
3. Click the "..." (three dots) menu in the top right
4. Click "Add connections"
5. Find and select your Worker from the list
6. Click "Confirm"

### 5.2 Repeat for All Relevant Pages

Repeat Step 5.1 for each page/database you want the bot to search.

**Tip**: If you connect the Worker to a parent page, it will have access to all child pages.

---

## Step 6: Enable the Sync

The sync is deployed but not yet running. Enable it:

```shell
npx workers capabilities enable slackQABot
```

**Expected output**: Confirmation that `slackQABot` is now enabled

**Verify**:
```shell
npx workers capabilities list
```

Look for `slackQABot` with status "enabled"

---

## Step 7: Test End-to-End

### 7.1 Post a Test Message

In your Slack channel, post:
```
? How do I deploy a worker?
```

(The `?` prefix is required)

### 7.2 Wait for Response

The bot checks for new messages every 1 minute, so expect:
- Response within 1-2 minutes
- Bot will reply in a thread
- Reply includes:
  - Answer based on Notion docs
  - "Sources:" section with links

### 7.3 Check Logs

If no response after 2 minutes, check logs:

```shell
npx workers runs list --plain | grep slackQABot | head -n1 | cut -f1 | xargs npx workers runs logs
```

**Look for**:
- `=== Slack Q&A Bot Sync Started ===`
- `Fetching messages from channel ...`
- `Found N relevant messages`
- `Processing message ...`
- `Posting reply to message ...`
- `=== Slack Q&A Bot Sync Completed ===`

---

## Step 8: Verify Everything Works

### Checklist

- [ ] Bot responds to messages starting with `?`
- [ ] Bot ignores messages without `?`
- [ ] Bot replies in thread
- [ ] Reply includes answer from Notion docs
- [ ] Reply includes "Sources:" with Notion page links
- [ ] Bot doesn't respond to its own messages
- [ ] Bot doesn't respond to old messages (only new ones after deployment)

---

## Common Issues & Solutions

### Issue: Bot doesn't respond

**Check 1**: Is the sync enabled?
```shell
npx workers capabilities list
```
If disabled, run:
```shell
npx workers capabilities enable slackQABot
```

**Check 2**: Are secrets configured?
```shell
npx workers secrets list
```
Should show `SLACK_BOT_TOKEN`, `CHANNEL_ID`, and `BOT_USER_ID`

**Check 3**: Is the bot invited to the channel?
In Slack: `/invite @YourBotName`

**Check 4**: Did the sync run?
```shell
npx workers runs list
```
Look for recent runs of `slackQABot`

---

### Issue: Bot replies "I couldn't find any Notion docs"

**Solution 1**: Connect Worker to Notion pages

The Worker needs explicit permission. Go to each page:
1. Click "..." → "Add connections"
2. Select your Worker
3. Click "Confirm"

**Solution 2**: Verify Notion search works

Check logs for Notion search results:
```shell
npx workers runs list --plain | head -n1 | cut -f1 | xargs npx workers runs logs | grep "Searching Notion"
```

**Solution 3**: Try broader search terms

The bot uses keyword search, not semantic search. Try:
- `? worker` instead of `? how to deploy`
- `? notion` instead of `? how do I use this?`

---

### Issue: "SLACK_BOT_TOKEN not configured" in logs

**Solution**: Secrets aren't set or weren't picked up

1. Set secrets again:
   ```shell
   npx workers secrets set SLACK_BOT_TOKEN="xoxb-..."
   npx workers secrets set CHANNEL_ID="C..."
   npx workers secrets set BOT_USER_ID="U..."
   ```

2. Redeploy:
   ```shell
   npx workers deploy
   ```

3. Wait 1-2 minutes for next sync run

---

### Issue: Bot responds to old messages

**Explanation**: On first run, the bot processes messages from the last 5 minutes

**Solution**: This is normal. After the first run, it will only process new messages.

---

### Issue: Slack API errors in logs

**Common errors**:

- `not_in_channel`: Bot not invited → run `/invite @BotName` in Slack
- `invalid_auth`: Wrong token → check `SLACK_BOT_TOKEN` secret
- `channel_not_found`: Wrong channel ID → verify `CHANNEL_ID`
- `missing_scope`: Bot missing permissions → add required scopes in Slack app config

---

## Manual Testing Commands

### Trigger sync manually (don't wait for schedule)
```shell
npx workers exec slackQABot
```

### View latest logs
```shell
npx workers runs list --plain | head -n1 | cut -f1 | xargs npx workers runs logs
```

### View all recent runs
```shell
npx workers runs list
```

### Check current configuration
```shell
npx workers capabilities list
npx workers secrets list
```

### Disable sync temporarily
```shell
npx workers capabilities disable slackQABot
```

### Re-enable sync
```shell
npx workers capabilities enable slackQABot
```

---

## Configuration Tweaks

### Change trigger from `?` to something else

Edit `src/index.ts` line 14:
```typescript
const TRIGGER_PREFIX = "!"; // Change to !, @bot, etc.
```

Then redeploy:
```shell
npm run build
npx workers deploy
```

### Change sync frequency

Edit `src/index.ts` line 304:
```typescript
schedule: "2m", // Check every 2 minutes instead of 1
```

Options: `"1m"`, `"5m"`, `"30m"`, `"1h"`, `"1d"`

Then redeploy.

---

## Monitoring & Maintenance

### Daily Health Check

```shell
# Check recent runs
npx workers runs list | head -n 5

# If any failures, check logs
npx workers runs logs <runId>
```

### Weekly Review

1. Check Slack for any unanswered questions
2. Review logs for errors or patterns
3. Update Notion pages to improve answers
4. Consider adjusting sync frequency based on usage

---

## Rollback / Disable

### Temporarily disable
```shell
npx workers capabilities disable slackQABot
```

### Remove secrets
```shell
npx workers secrets rm SLACK_BOT_TOKEN
npx workers secrets rm CHANNEL_ID
npx workers secrets rm BOT_USER_ID
```

### Delete Slack bot
1. Go to https://api.slack.com/apps
2. Select your app
3. Settings → Basic Information → "Delete App"

---

## Success Criteria

You know the deployment is successful when:

1. ✅ `npx workers capabilities list` shows `slackQABot` as enabled
2. ✅ `npx workers secrets list` shows required secrets
3. ✅ Posting `? test` in Slack gets a response within 2 minutes
4. ✅ Response includes answer + sources from Notion
5. ✅ Logs show no errors
6. ✅ Bot doesn't respond to messages without `?`

---

## Support & Debugging

### Get help
- Check logs: `npx workers runs logs <runId>`
- Review README.md for architecture details
- Check CLAUDE.md for Worker SDK reference

### Log structure
Each request has a unique 8-character request ID for tracing:
```
[abc12345] Fetching messages from channel ...
[abc12345] Found 1 relevant messages
[abc12345] Processing message ...
```

Use the request ID to trace a single message through the system.

---

## Appendix: Environment Variables

| Variable | Required | Example | Description |
|----------|----------|---------|-------------|
| `SLACK_BOT_TOKEN` | Yes | `xoxb-123-456-abc` | Slack Bot User OAuth Token |
| `CHANNEL_ID` | Yes | `C01234ABCDE` | Slack channel ID to monitor |
| `BOT_USER_ID` | Yes | `U01234ABCDE` | Bot's user ID (prevents self-replies) |
| `SLACK_SIGNING_SECRET` | No | `abc123...` | For webhook verification (future use) |
| `ANTHROPIC_API_KEY` | No | `sk-ant-...` | For LLM answer generation (future use) |

Set via: `npx workers secrets set VARIABLE="value"`

---

**Deployment Date**: [Fill in when completed]
**Deployed By**: [Your name]
**Workspace**: [Notion workspace name]
**Slack Channel**: [Channel name and ID]
