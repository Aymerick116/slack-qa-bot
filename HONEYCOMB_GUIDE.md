# Honeycomb Quick Start Guide for Slack Q&A Bot

## Overview

Honeycomb helps you understand what your bot is doing by showing you **traces** - visual timelines of each operation.

## The Three Main Views You'll Use

### 1. COUNT - "How much data am I getting?"

**What it shows:** Total number of events over time

**How to use it:**
```
VISUALIZE: COUNT
Time: Last 1 hour
```

**What you'll see:** A line graph showing activity

**What this tells you:**
- ✅ Is my bot running? (you should see activity every minute)
- ✅ How many questions were processed?
- ✅ Are there any gaps in data?

---

### 2. HEATMAP - "Where should I look for problems?"

**What it shows:** Distribution of operation durations (how long things take)

**How to use it:**
```
VISUALIZE: HEATMAP(duration_ms)
Time: Last 1 hour
```

**What you'll see:** A heatmap with dots - each dot is one trace

**Reading the heatmap:**
- **X-axis (horizontal)**: Time
- **Y-axis (vertical)**: Duration (how long it took)
- **Dot color**: Darker = more traces at that duration
- **Dots higher up** = slower operations (potential problems!)

**What to look for:**
- 🔴 Dots way above others = unusually slow operations
- 🟢 Consistent pattern = healthy, predictable performance
- 🔴 Dots missing = bot stopped working

**Click any dot to see the full trace!**

---

### 3. TRACE WATERFALL - "What exactly happened?"

**What it shows:** Step-by-step timeline of what your bot did

**How to get here:** Click any dot in the heatmap

**What you'll see:**

```
qa_bot_sync (1.2s total)                    [████████████████████]
  ├─ fetch_slack_messages (0.3s)            [████]
  ├─ process_message (0.8s)                 [████████████]
  │   ├─ search_notion (0.4s)               [██████]
  │   │   └─ fetch_notion_blocks (0.3s)     [████]
  │   ├─ generate_answer (0.3s)             [████]
  │   └─ post_slack_reply (0.1s)            [██]
```

**Reading the waterfall:**
- **Indentation** = parent/child relationship
- **Bar length** = how long that operation took
- **Nested spans** = operations that happened inside other operations

---

## Real-World Scenarios for Your Bot

### Scenario 1: "Bot didn't respond to my question"

**Steps:**
1. Go to Query
2. Set time to when you asked the question
3. Run: `HEATMAP(duration_ms)`
4. Look for a trace around that time
5. Click the trace

**What to check in the trace:**
- ✅ Did `fetch_slack_messages` run? → Yes? Bot fetched messages
- ✅ Did `process_message` appear? → No? Message was filtered out (check if you started with `?`)
- ✅ Did all child spans complete? → No? Something failed

**Common causes:**
- Message didn't start with `?`
- Bot was looking in wrong time window
- Error in one of the operations

---

### Scenario 2: "Bot is slow"

**Steps:**
1. Run: `HEATMAP(duration_ms) WHERE name = "process_message"`
2. Look at the Y-axis - how high are the dots?
3. Click a slow trace (dot near the top)

**What to check:**
- **Look at the waterfall** - which bar is longest?
  - `search_notion` long? → Notion API is slow or fetching too much data
  - `generate_answer` long? → Claude is taking time (check token counts)
  - `post_slack_reply` long? → Slack API is slow

**Example:**
If `generate_answer` is 5 seconds and others are <1 second, that's your bottleneck!

---

### Scenario 3: "Bot gave a wrong answer"

**Steps:**
1. Find the trace for that specific message:
   ```
   WHERE message.text CONTAINS "part of your question"
   VISUALIZE: HEATMAP(duration_ms)
   ```
2. Click the trace
3. Look at the attributes (right side panel)

**What to check:**
- **notion.total_results**: How many Notion pages were found?
  - 0 results? → Bot had no context to answer from
  - Too many? → Might be getting irrelevant docs
- **rag.context_length**: How much text was sent to Claude?
  - Too short? → Not enough information
  - Too long? → Might include irrelevant info
- **claude.input_tokens / claude.output_tokens**: Token usage
  - Check if hitting limits

---

### Scenario 4: "How much is Claude costing me?"

**Steps:**
1. Run this query:
   ```
   VISUALIZE: SUM(claude.input_tokens) + SUM(claude.output_tokens)
   WHERE name = "generate_answer"
   Time: Last 24 hours
   ```

**What you'll see:** Total tokens used

**Cost calculation:**
- Claude Haiku pricing: ~$0.25 per 1M input tokens, ~$1.25 per 1M output tokens
- Example: If you see 100,000 total tokens/day = ~$0.15/day

**To reduce costs:**
- Check `rag.context_length` - are you sending too much context?
- Filter Notion results better
- Use shorter snippets

---

## Key Attributes to Understand

When you click a trace, you'll see attributes on the right. Here's what they mean:

### Slack Attributes
- `slack.channel_id`: Which Slack channel
- `slack.message_count`: Messages fetched from Slack
- `slack.filtered_count`: Messages matching `?` prefix
- `slack.ok`: Whether Slack API call succeeded

### Notion Attributes
- `notion.query`: The search query sent to Notion
- `notion.results_count`: Number of pages found
- `notion.total_results`: Total results after filtering
- `notion.blocks_count`: Number of content blocks fetched per page
- `notion.snippet_length`: Length of text extracted

### Claude Attributes (RAG)
- `rag.query`: The user's question
- `rag.notion_results_count`: How many Notion docs were used
- `rag.context_length`: Total characters of context sent
- `rag.prompt_length`: Full prompt size
- `claude.model`: Which Claude model was used
- `claude.input_tokens`: Tokens sent to Claude (costs $$$)
- `claude.output_tokens`: Tokens generated by Claude (costs $$$)
- `claude.answer_length`: Length of answer in characters
- `answer.has_fallback`: Whether it used fallback answer (no API key or error)

### Message Attributes
- `message.ts`: Slack message timestamp (unique ID)
- `message.user`: User who asked the question
- `message.text`: The full question text
- `message.processed`: Whether it completed successfully

### Sync Attributes
- `sync.request_id`: Unique ID for this sync run
- `sync.messages_fetched`: Total messages fetched
- `sync.messages_new`: New messages to process
- `sync.messages_processed`: Successfully processed count

---

## Useful Queries to Save

### 1. Show me questions asked today
```
WHERE name = "process_message"
VISUALIZE: HEATMAP(duration_ms)
Time: Last 24 hours
```

### 2. Show me errors
```
WHERE error = true
VISUALIZE: COUNT
GROUP BY: name
```

### 3. Average tokens per question
```
WHERE name = "generate_answer"
VISUALIZE: AVG(claude.input_tokens + claude.output_tokens)
Time: Last 7 days
```

### 4. Find questions with no Notion results
```
WHERE rag.notion_results_count = 0
VISUALIZE: COUNT
```

### 5. Slowest operations by type
```
VISUALIZE: P95(duration_ms)
GROUP BY: name
```

---

## Quick Tips

### Tip 1: Use Filters
Add `WHERE` clauses to narrow down:
```
WHERE message.text CONTAINS "honeycomb"
WHERE notion.results_count > 3
WHERE duration_ms > 2000
```

### Tip 2: Group By for Patterns
```
GROUP BY: name          → See performance by operation type
GROUP BY: message.user  → See activity by user
GROUP BY: error         → Separate errors from success
```

### Tip 3: Save Useful Queries
When you find a useful query, click "Save Query" to reuse it later!

### Tip 4: Set Up Alerts (Optional)
You can create Triggers to notify you when:
- Error rate is high
- Response time is slow
- Token usage spikes

---

## Your First Real Investigation

Let's practice! Post this question in Slack:
```
? How do I use Honeycomb to debug my bot?
```

Wait 1 minute, then:

1. **Go to Honeycomb Query**
2. **Run:** `HEATMAP(duration_ms) WHERE name = "process_message"`
3. **Find the most recent dot** (rightmost)
4. **Click it**
5. **Look at the waterfall:**
   - How long did the whole process take?
   - Which step was slowest?
   - Click on `generate_answer` span - how many tokens did Claude use?
6. **Check attributes:**
   - `notion.total_results` - how many docs did it find?
   - `rag.context_length` - how much context was sent to Claude?
   - `claude.input_tokens` + `claude.output_tokens` - total token usage

Now you understand what happened when your bot answered that question!

---

## Summary

**Think of Honeycomb as your bot's "flight recorder":**
- Every operation is recorded
- You can replay what happened
- You can see exact timings and data
- You can find patterns and problems

**The workflow:**
1. **Heatmap** → Find interesting traces (slow, errors, specific time)
2. **Click trace** → See waterfall of what happened
3. **Check attributes** → Understand the details
4. **Add filters** → Narrow down to specific issues

**Most useful for debugging:**
- "Why didn't the bot respond?" → Check if `process_message` span exists
- "Why was it slow?" → Look at waterfall, find longest bar
- "Why wrong answer?" → Check `notion.results_count` and `rag.context_length`
- "How much am I spending?" → Sum up `claude.*_tokens`

Happy debugging! 🐝
