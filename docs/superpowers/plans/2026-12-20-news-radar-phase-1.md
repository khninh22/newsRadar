# News Radar Phase 1 (Core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collect 32 feeds, merge duplicates, summarise in Vietnamese with a free LLM, and send noteworthy stories to the owner's private Telegram chat.

**Architecture:** One Node process. A scheduler ticks every 30 s and runs `collect → enrich → notify`; every stage reads and writes SQLite, so a restart resumes where it stopped. Network, clock, LLM and Telegram are injected, so tests never touch the network.

**Tech Stack:** Node 24 running TypeScript directly (type stripping, no build step), better-sqlite3, rss-parser, grammY, croner, zod, yaml, vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-news-radar-design.md`

## Global Constraints

- ESM, `"type": "module"`, relative imports end in `.ts`; only erasable TS syntax (no enums, no parameter properties).
- Categories: `security`, `ai`, `tech`, `deal`. All user-facing copy is Vietnamese.
- Times are stored as UTC epoch milliseconds (`INTEGER`).
- User-Agent is exactly `Mozilla/5.0 (compatible; NewsRadar/1.0)`; no personal data in any request.
- Only `http`/`https` links are stored or sent. Feed text is untrusted: HTML-escape it in Telegram, delimit it as data in prompts.
- Secrets come only from `.env` (git-ignored) and are never logged, including inside error messages.
- Tests make no real network calls. Full check: `npm run check` (typecheck and tests).
- Do not commit unless the owner asks; each task ends with `npm run check` green instead.

## Review Focus

1. Feed returns HTML or an empty body with status 200: counts as a source failure, not as "no news". (Task 3)
2. Excerpt fetch redirected to a private address (`http://127.0.0.1`, `169.254.169.254`): refused at every hop. (Task 3)
3. Crash after Telegram accepted a message but before it was recorded: at most that one message repeats; nothing is lost. (Task 7)
4. LLM returns fewer items than sent, unknown ids, or text wrapped in a code fence: valid items are saved, the rest stay pending. (Task 5)
5. Title or summary containing `<`, `&`, or a summary over Telegram's 4096 characters: still sends. (Task 7)

## File Structure

| File | Responsibility |
|---|---|
| `src/types.ts` | Shared types |
| `src/config.ts` | Load and validate `config.yaml`, `sources.yaml` |
| `src/db.ts` | Open SQLite, create schema, prune |
| `src/text.ts` | Pure text helpers |
| `src/http.ts` | Safe fetch: timeout, size cap, private-address block |
| `src/fetchers.ts` | One parser per source type |
| `src/stories.ts` | Merge articles into stories |
| `src/collect.ts` | Due sources, backoff, first-run rules, excerpt fill |
| `src/ai.ts` | Prompt, providers, verification, quota, batching |
| `src/score.ts` | Score and alert decision |
| `src/notify.ts` | Message format, outbox, retries, edits |
| `src/main.ts` | Wiring, scheduler, bot buttons, shutdown |
| `test/*.test.ts` | One file per module |

---

### Task 1: Project, configuration and database

**Files:** Create `package.json`, `tsconfig.json`, `.gitignore`, `.env.example`, `config.yaml`, `sources.yaml`, `src/types.ts`, `src/config.ts`, `src/db.ts`, `test/config.test.ts`, `test/db.test.ts`

**Interfaces — Produces:**

```ts
type Category = 'security' | 'ai' | 'tech' | 'deal';
type SourceType = 'rss' | 'cisa_kev' | 'github_advisories' | 'hf_papers' | 'openrouter_free' | 'telegram_public';
interface Source { id: string; name: string; type: SourceType; url: string; category: Category; interval_minutes: number; trust: 1 | 2 | 3; block: string[] }
interface RawItem { title: string; url: string; excerpt: string; publishedAt: number | null; key?: string }  // key: CVE or model id, for baseline sources
loadSources(path: string): Source[]
loadConfig(path: string): Config   // thresholds, ai.providers[], batching, retention_days
openDb(path: string): Db           // Db = better-sqlite3 Database
prune(db: Db, now: number, days: number): void
```

Tables follow spec §10. Additions: `sources_state(next_at, failing_since, warned)`, `stories(silent, ai_status 'pending'|'done'|'failed'|'skipped', ai_attempts, created_at)`. `kev_seen` is generalised to `seen_keys(source_id, key)` so OpenRouter uses it too. `notifications` also carries source warnings under key `source:<id>:<failing_since>`.

- [ ] **Step 1: Write failing tests**
  - `loadSources` on the real `sources.yaml`: 32 entries, unique ids, counts security 10 / ai 8 / tech 6 / deal 8.
  - `loadSources` rejects a duplicate id and a `file://` URL, and the error names the source id.
  - `loadConfig` on the real `config.yaml`: thresholds `{security: 11, ai: 11, tech: 12, deal: 9}`, `retention_days` 90.
  - `openDb` twice on one file is idempotent; `prune` removes a 91-day-old story with its articles and keeps an 89-day-old one; `seen_keys` is never pruned.
- [ ] **Step 2: Run `npx vitest run`**, expect failures.
- [ ] **Step 3: Implement.** Trust and intervals from spec §6 (security and deal 10 minutes, ai and tech 15). WAL mode, foreign keys on.
- [ ] **Step 4: Run `npm run check`**, expect pass.

### Task 2: Text helpers

**Files:** Create `src/text.ts`, `test/text.test.ts`

**Interfaces — Produces:** `normalizeUrl(url): string | null`, `stripHtml(html): string`, `titleTokens(title): Set<string>`, `jaccard(a, b): number`, `extractCves(text): string[]`, `truncate(text, max): string`, `escapeHtml(text): string`

- [ ] **Step 1: Write failing tests**
  - `normalizeUrl('https://www.Example.com/a/?utm_source=x&id=2#top')` → `https://example.com/a?id=2`; `javascript:alert(1)` → `null`.
  - `stripHtml('<p>a &amp; b</p><script>x</script>')` → `a & b`.
  - `extractCves('cve-2026-1234, CVE-2026-1234')` → `['CVE-2026-1234']`.
  - Jaccard of "Node.js patches critical JSON.parse RCE" and "Critical JSON.parse RCE patched in Node.js" ≥ 0.6; two unrelated titles < 0.2; two empty sets → 0.
  - Chinese titles yield character-pair tokens, so different titles score < 0.6.
- [ ] **Step 2: Run**, expect fail. **Step 3: Implement.** **Step 4: `npm run check`**, expect pass.

### Task 3: Safe HTTP and fetchers

**Files:** Create `src/http.ts`, `src/fetchers.ts`, `test/http.test.ts`, `test/fetchers.test.ts`

**Interfaces — Produces:**

```ts
interface HttpResult { status: number; body: string; etag?: string; lastModified?: string }
type Http = (url: string, opts?: { headers?: Record<string,string>; timeoutMs?: number; maxBytes?: number; publicOnly?: boolean }) => Promise<HttpResult>
createHttp(fetchImpl?: typeof fetch, lookup?: (host: string) => Promise<string[]>): Http
isPrivateAddress(ip: string): boolean
parseItems(source: Source, body: string): Promise<RawItem[]>   // throws on malformed input
metaDescription(html: string): string
```

- [ ] **Step 1: Write failing tests**
  - `isPrivateAddress`: true for `127.0.0.1`, `10.0.0.1`, `172.16.0.1`, `192.168.1.1`, `169.254.169.254`, `::1`, `fd00::1`, `::ffff:127.0.0.1`; false for `8.8.8.8`.
  - `publicOnly` refuses a redirect from a public host to `http://127.0.0.1/`; a body over `maxBytes` is refused.
  - One small inline sample per source type parses to the expected title, URL, date and excerpt. KEV: `key` is the CVE, title ends with it, URL `https://nvd.nist.gov/vuln/detail/<CVE>`, date from `dateAdded`. GitHub advisory: title is `<summary> (<CVE>)`. HF paper: URL `https://huggingface.co/papers/<id>`, date from `submittedOnDailyAt`. OpenRouter: only `:free` ids. Telegram: first line is the title, URL `https://t.me/<data-post>`.
  - Every type throws on `<html>login</html>` and on an empty body.
- [ ] **Step 2: Run**, expect fail.
- [ ] **Step 3: Implement.** Follow redirects by hand (5 at most) so each hop is checked. Defaults: 20 s, 10 MB.
- [ ] **Step 4: `npm run check`**, expect pass.

### Task 4: Stories and collection

**Files:** Create `src/stories.ts`, `src/collect.ts`, `test/stories.test.ts`, `test/collect.test.ts`

**Interfaces**
- Consumes: Tasks 1-3.
- Produces: `addArticle(db, source, item, now, opts: { silent: boolean }): { storyId: number; isNew: boolean }`, `mainArticle(db, storyId): Article`, `otherSourceCount(db, storyId): number`, `collect(deps: { db, sources, http, now: () => number }): Promise<void>`

- [ ] **Step 1: Write failing story tests** (spec §7)
  - Same normalized URL from two sources → one story, two articles. Same source and URL twice → one article.
  - Same CVE in title at 6 days → merged; at 8 days → separate.
  - Similar title, same category, 47 h → merged; 49 h → separate; different category → separate.
  - Deals at similarity 0.7 → separate. A KEV item merges only on its own CVE, never on title similarity.
  - Main article is the one with highest trust whatever the arrival order; ties go to the earliest.
- [ ] **Step 2: Write failing collect tests**
  - First run stores items ≤ 48 h old as silent stories; later runs store items ≤ 7 days old as not silent.
  - First KEV run fills `seen_keys` and queues nothing; a CVE new on the second run queues an urgent notification `cve:<CVE>` even if `dateAdded` is 10 days old. OpenRouter follows the same baseline rule without the urgent alert.
  - Titles matching `block` are dropped. Undated items use `now`.
  - A 304 counts as success. A failure backs off interval × 2ⁿ, capped at 6 h; other sources still run. Failing for 24 h creates exactly one warning, and recovery resets it.
  - An excerpt under 100 characters triggers one `publicOnly` request (10 s, 1 MB); if that fails the item is still stored.
- [ ] **Step 3: Run**, expect fail. **Step 4: Implement**, at most 5 sources at once. **Step 5: `npm run check`**, expect pass.

### Task 5: AI enrichment

**Files:** Create `src/ai.ts`, `test/ai.test.ts`

**Interfaces — Produces:**

```ts
interface LlmProvider { id: string; maxRequests: number; maxTokens: number; complete(system: string, user: string): Promise<{ text: string; tokens: number }> }
createProviders(config: Config, env: Record<string, string | undefined>): LlmProvider[]   // skips providers without a key
verifyEnrichment(e: Enrichment, source: string): { value: Enrichment; summaryOk: boolean }
enrich(deps: { db, providers, config, now }): Promise<void>
```

Both providers use their OpenAI-compatible `/chat/completions` endpoint, so one client serves Groq and Gemini.

- [ ] **Step 1: Write failing tests**
  - A batch goes out at 10 pending stories, or when the oldest waits > 5 min (security, deal) or > 20 min (ai, tech), or at once if a story is urgent; otherwise no call.
  - Results are saved by id; a missing item, an unknown id and a fenced JSON reply behave as in Review Focus 4.
  - `verifyEnrichment` clears a `deal_code` or CVE absent from the source; a summary with an unseen CVE or version gives `summaryOk: false`. After one retry the summary is dropped and the original title kept.
  - Groq failing, or at 80% of either limit, moves to Gemini. All at 80%: only urgent, security and deal stories are sent. Usage resets on a new UTC day.
  - A story pending > 48 h becomes `skipped`. No providers configured: no throw.
  - The prompt contains the importance table and deal types from spec §2 and §8, and says region limits do not lower importance.
- [ ] **Step 2: Run**, expect fail. **Step 3: Implement.** **Step 4: `npm run check`**, expect pass.

### Task 6: Scoring

**Files:** Create `src/score.ts`, `test/score.test.ts`

**Interfaces — Produces:** `score(importance: number, trust: number, otherSources: number): number`, `queueAlerts(db, config, now): number` (inserts `story:<id>` rows, returns how many)

- [ ] **Step 1: Write failing tests**
  - `score(4, 3, 0)` = 11; `score(3, 2, 5)` = 11.
  - Queued: at threshold. Not queued: below threshold, silent, `irrelevant`, a deal whose `deal_type` is `other`, expired deal, first article > 24 h old, already urgent, already queued.
  - AI pending 31 min with trust 2 and 3 other sources in `security` → queued with importance 3; pending 29 min → not.
  - A story below threshold is queued after another source joins.
- [ ] **Step 2: Run**, expect fail. **Step 3: Implement.** **Step 4: `npm run check`**, expect pass.

### Task 7: Telegram

**Files:** Create `src/notify.ts`, `test/notify.test.ts`

**Interfaces — Produces:**

```ts
interface Button { text: string; data: string }
interface Messenger { send(html: string, buttons?: Button[]): Promise<number>; edit(id: number, html: string, buttons?: Button[]): Promise<void> }
formatStory(view: StoryView): string
deliver(deps: { db, messenger, now }): Promise<void>
recordFeedback(db, data: string, now): boolean   // data is 'fb:<storyId>:up' | 'fb:<storyId>:down'
```

- [ ] **Step 1: Write failing tests**
  - Format matches the spec §9 sample without the Radar link; labels `🔴 LỖ HỔNG`, `🤖 AI`, `💻 CÔNG NGHỆ`, `🎁 ƯU ĐÃI`; region shows as `Chỉ ghi áp dụng tại: …`. Review Focus 5 inputs produce valid HTML ≤ 4096 characters.
  - Urgent before AI is done sends English, then edits the same message once the Vietnamese text exists.
  - More than 5 urgent CVEs waiting → one combined message; all marked sent.
  - A failed send retries after `retry_after`, or with growing delay, and stops after 5 attempts. Sent rows never send again after reopening the database.
  - `recordFeedback` rejects malformed data.
- [ ] **Step 2: Run**, expect fail. **Step 3: Implement.** **Step 4: `npm run check`**, expect pass.

### Task 8: Wiring and live check

**Files:** Create `src/main.ts`, `README.md` (Vietnamese setup guide), `test/pipeline.test.ts`

**Interfaces — Consumes:** everything above. `node src/main.ts --once` runs one cycle; `--dry-run` prints messages instead of sending and needs no keys.

- [ ] **Step 1: Write failing pipeline test:** with fake HTTP, LLM and messenger, run two cycles: the first sends nothing; in the second a new KEV entry and a high-importance story each send once; a third cycle sends nothing.
- [ ] **Step 2: Implement.** Non-overlapping 30 s tick; errors in one stage are logged and do not stop the others; only the owner's chat id may use buttons; `/stats` replies with stories, requests and tokens per day; prune daily; clean shutdown on SIGINT.
- [ ] **Step 3: `npm run check`**, expect pass.
- [ ] **Step 4: Live dry run** against the real feeds: `node src/main.ts --once --dry-run`. Expected: every source reports success or a named error, and the story count is above 0. Fix source entries that fail.
- [ ] **Step 5: With the owner's keys in `.env`:** run live, confirm a Vietnamese message arrives, then start the 3-day acceptance run from spec §12.
