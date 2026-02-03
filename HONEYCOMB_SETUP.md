# Honeycomb Observability Setup

This document explains how to set up and use Honeycomb for observability and tracing in the Slack Q&A bot.

## What Does Honeycomb Provide?

Honeycomb gives you comprehensive observability across the entire Q&A lifecycle:

- **Full request traces**: Track a question from Slack → Notion search → Claude → reply
- **API performance metrics**: Monitor latency for each API call (Slack, Notion, Claude)
- **Error tracking**: Get structured error data with stack traces and context
- **Debugging power**: Quickly diagnose why the bot failed or gave bad answers

## Setup Instructions

### 1. Create Honeycomb Account

1. Go to https://honeycomb.io and sign up for a free account
2. Create a new dataset named `slack-qa-bot-dev`
3. Navigate to Settings → API Keys
4. Create a new API key and copy it

### 2. Configure API Key

**For local development:**
Add to your `.env` file:
```bash
HONEYCOMB_API_KEY=your-api-key-here
```

**For production (Notion Workers):**
```bash
npx workers secrets set HONEYCOMB_API_KEY="your-api-key-here" --env=dev
```

### 3. Deploy and Test

```bash
# Build and deploy
npm run build
npx workers deploy --env=dev

# Trigger sync manually to test
npx workers exec slackQABot --env=dev

# Post a test question in Slack
# "? test honeycomb tracing"
```

### 4. View Traces in Honeycomb

1. Go to https://ui.honeycomb.io
2. Select dataset: `slack-qa-bot-dev`
3. Look for traces with name `qa_bot_sync`

## Trace Structure

Each sync execution creates one root trace with these child spans:

```
[TRACE] qa_bot_sync (root span)
├── [SPAN] fetch_slack_messages
│   └── [EVENT] slack_api_response
├── [SPAN] process_message (per message)
│   ├── [SPAN] search_notion
│   │   ├── [EVENT] notion_search_response
│   │   └── [SPAN] fetch_notion_blocks (per page)
│   ├── [SPAN] generate_answer
│   │   ├── [EVENT] build_rag_context
│   │   └── [EVENT] claude_api_response
│   └── [SPAN] post_slack_reply
│       └── [EVENT] slack_post_response
```

## Key Attributes and Metrics

### Slack Metrics
- `slack.channel_id`: The Slack channel
- `slack.message_count`: Number of messages fetched
- `slack.filtered_count`: Messages after filtering (with `?` prefix)
- `slack.ok`: Whether API call succeeded

### Notion Metrics
- `notion.query`: The search query
- `notion.results_count`: Number of pages found
- `notion.total_results`: Total results returned
- `notion.blocks_count`: Blocks fetched per page
- `notion.snippet_length`: Length of extracted content

### Claude Metrics
- `rag.query`: The user's question
- `rag.notion_results_count`: Number of Notion docs used
- `rag.context_length`: Length of RAG context
- `rag.prompt_length`: Full prompt length
- `claude.model`: Model used (claude-3-haiku-20240307)
- `claude.input_tokens`: Input tokens used
- `claude.output_tokens`: Output tokens generated
- `claude.answer_length`: Length of generated answer
- `answer.has_fallback`: Whether fallback answer was used

### Message Metrics
- `message.ts`: Slack message timestamp
- `message.user`: User who asked question
- `message.text`: The question text
- `message.processed`: Successfully processed or not

### Sync Metrics
- `sync.request_id`: Unique ID for this sync run
- `sync.start_time`: When sync started
- `sync.messages_fetched`: Total messages fetched
- `sync.messages_new`: New messages to process
- `sync.messages_processed`: Messages successfully processed

## Useful Honeycomb Queries

### Average Claude Token Usage
```
AVG(claude.input_tokens) + AVG(claude.output_tokens) WHERE name = "generate_answer"
```

### P95 Latency by API
```
HEATMAP(duration_ms) WHERE name IN ["fetch_slack_messages", "search_notion", "generate_answer", "post_slack_reply"]
```

### Error Rate by Operation
```
COUNT WHERE error = true GROUP BY name
```

### Questions with No Notion Results
```
COUNT WHERE rag.notion_results_count = 0
```

### Recent Failed Messages
```
WHERE message.processed = false ORDER BY timestamp DESC
```

### Token Usage Over Time
```
SUM(claude.input_tokens + claude.output_tokens) GROUP BY time
```

## Debugging Scenarios

### Scenario 1: "Bot didn't respond to my question"

**Query:**
```
WHERE message.text CONTAINS "my question text"
```

**What to check:**
- Did `fetch_slack_messages` find it?
- Was it filtered out (check `slack.filtered_count`)?
- Did `search_notion` find any results?
- Did `generate_answer` run successfully?
- Did `post_slack_reply` succeed?

### Scenario 2: "Answers are slow"

**Query:**
```
HEATMAP(duration_ms) GROUP BY name
```

**What to check:**
- Which API call has the highest P95 latency?
- Usually Claude (`generate_answer`) or Notion block fetching (`fetch_notion_blocks`)

### Scenario 3: "Bot gave wrong answer"

**Query:**
```
WHERE message.ts = "1234567890.123456"
```

**What to check:**
- Look at `notion.query` - was the search query good?
- Check `notion.results_count` - did it find relevant docs?
- Look at `rag.context_length` - is context too short/long?
- Check logs for actual snippets sent to Claude

### Scenario 4: "High Claude costs"

**Query:**
```
SUM(claude.input_tokens + claude.output_tokens) / COUNT GROUP BY date
```

**What to check:**
- Average tokens per question
- Identify expensive queries with high `claude.input_tokens`
- Check if `rag.context_length` is unnecessarily large

## Disabling Honeycomb

If you don't want to use Honeycomb, simply don't set the `HONEYCOMB_API_KEY` environment variable. The bot will log a warning and continue working normally without tracing:

```
[Honeycomb] API key not set, tracing disabled
```

## Cost Considerations

Honeycomb free tier includes:
- 20M events/month
- 7 days retention
- Unlimited users
- Full query capabilities

With 1-minute sync frequency and ~10-15 spans per question, you can handle thousands of questions per month within the free tier.

## Architecture Notes

- Uses OpenTelemetry for vendor-neutral instrumentation
- All HTTP calls are automatically traced by Honeycomb SDK
- Spans nest automatically via OpenTelemetry context propagation
- Errors are captured with full stack traces and context
- All functions use `withSpan()` helper for consistent tracing
