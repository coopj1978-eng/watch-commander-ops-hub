import Anthropic from "@anthropic-ai/sdk";
import { secret } from "encore.dev/config";
import log from "encore.dev/log";
import { Subscription, Topic } from "encore.dev/pubsub";
import db from "../db";
import { canUseAssistant } from "../lib/assistantRules";
import { BETAS, EFFORT, MAX_ROUNDS, MAX_TOKENS, MODEL, SYSTEM_PROMPT, TOOLS } from "./prompt";
import { runTool, type Viewer } from "./tools";

// One reply from the assistant: Claude is asked, any tools it calls are run
// and their results sent back, until it answers. It runs off a queue, not in
// the request, so a long report doesn't time out and a phone going to sleep
// doesn't lose it; the page asks for the chat every couple of seconds.
//
// The conversation is only ever added to, never edited: Claude's earlier
// thinking is tied to the exact conversation before it.

// The Anthropic API key, set in Encore Cloud (Settings → Secrets) as
// AnthropicApiKey. Never in the code or a chat.
const anthropicApiKey = secret("AnthropicApiKey");

export function assistantSwitchedOn(): boolean {
  try { return anthropicApiKey().trim().length > 20; } catch { return false; }
}

let client: Anthropic | null = null;
function claude(): Anthropic {
  client ??= new Anthropic({ apiKey: anthropicApiKey().trim(), maxRetries: 3, timeout: 5 * 60_000 });
  return client;
}

export interface TurnEvent {
  chatId: number;
  turnId: string;
}

export const assistantTurns = new Topic<TurnEvent>("assistant-turns", { deliveryGuarantee: "at-least-once" });

const _worker = new Subscription(assistantTurns, "run-assistant-turn", {
  handler: async (e) => { await runTurn(e.chatId, e.turnId); },
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 2, minBackoff: "5s" },
});

type Message = Anthropic.Beta.BetaMessageParam;

async function saveMessages(chatId: number, messages: Message[]) {
  await db.rawExec(`UPDATE assistant_chats SET messages = $2::text::jsonb, updated_at = NOW() WHERE id = $1`, chatId, JSON.stringify(messages));
}

async function finish(chatId: number, status: "idle" | "failed", note: string | null) {
  await db.rawExec(`UPDATE assistant_chats SET status = $2, error = $3, updated_at = NOW() WHERE id = $1`, chatId, status, note);
}

/** Runs the reply waiting on a chat. Never throws: problems are kept on the chat. */
export async function runTurn(chatId: number, turnId: string): Promise<void> {
  // Claim it, so a repeated delivery does nothing.
  const chat = await db.rawQueryRow<{ user_id: string; messages: Message[] }>(
    `UPDATE assistant_chats SET turn_id = NULL, updated_at = NOW()
     WHERE id = $1 AND turn_id = $2 AND status = 'working'
     RETURNING user_id, messages`,
    chatId, turnId
  );
  if (!chat) return;

  try {
    const u = await db.rawQueryRow<{ id: string; name: string; role: string; is_admin: boolean; watch_unit: string | null; is_active: boolean; left_at: Date | null }>(
      `SELECT id, name, role, is_admin, watch_unit, is_active, left_at FROM users WHERE id = $1`, chat.user_id
    );
    if (!u || !u.is_active || u.left_at || !canUseAssistant({ role: u.role, isAdmin: u.is_admin })) {
      await finish(chatId, "failed", "The Station Assistant is for Watch and Crew Commanders.");
      return;
    }
    if (!assistantSwitchedOn()) {
      await finish(chatId, "failed", "The assistant isn't switched on yet: the Anthropic API key needs adding in Encore Cloud.");
      return;
    }
    const viewer: Viewer = { id: u.id, name: u.name, role: u.role, isAdmin: u.is_admin, watch: u.watch_unit };
    const messages = [...chat.messages];

    for (let round = 0; round <= MAX_ROUNDS; round++) {
      const res = await claude().beta.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        betas: BETAS,
        fallbacks: "default",
        thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
        output_config: { effort: EFFORT },
        cache_control: { type: "ephemeral" },
        system: SYSTEM_PROMPT,
        tools: TOOLS as Anthropic.Beta.BetaTool[],
        messages,
      });
      log.info("assistant reply", {
        chat_id: chatId, round, stop: res.stop_reason, model: res.model,
        input: res.usage.input_tokens, output: res.usage.output_tokens,
        cache_read: res.usage.cache_read_input_tokens ?? 0, cache_write: res.usage.cache_creation_input_tokens ?? 0,
      });

      if (res.stop_reason === "refusal") {
        if (res.content.length) {
          messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
          await saveMessages(chatId, messages);
        }
        await finish(chatId, "idle", "Claude couldn't help with that one (its safety checks stopped the reply). Try asking it a different way.");
        return;
      }

      messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
      const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");

      if (res.stop_reason !== "tool_use" || !calls.length) {
        await saveMessages(chatId, messages);
        await finish(chatId, "idle", res.stop_reason === "max_tokens" ? "That reply was cut short — ask it to carry on." : null);
        return;
      }

      // Run what it asked for. Past the limit, nothing more is run and it's told to answer.
      const last = round === MAX_ROUNDS;
      const results: Anthropic.Beta.BetaContentBlockParam[] = [];
      for (const call of calls) {
        if (last) {
          results.push({ type: "tool_result", tool_use_id: call.id, content: "Not run: the tool limit for this message was reached.", is_error: true });
          continue;
        }
        const out = await runTool(call.name, call.input, { chatId, viewer, toolUseId: call.id });
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: out.content as Anthropic.Beta.BetaToolResultBlockParam["content"],
          ...(out.is_error ? { is_error: true } : {}),
        });
      }
      if (round === MAX_ROUNDS - 1) {
        results.push({ type: "text", text: "[Tool limit] That's the last of the tools for this message — answer now with what you have, and say what you couldn't check." });
      }
      messages.push({ role: "user", content: results });
      await saveMessages(chatId, messages);
      if (last) {
        await finish(chatId, "idle", "It stopped after looking things up for a while — ask it to carry on if the answer isn't complete.");
        return;
      }
    }
  } catch (err) {
    log.error(err as Error, "assistant turn failed", { chat_id: chatId });
    const status = err instanceof Anthropic.APIError ? err.status : undefined;
    const msg = status === 401 || status === 403
      ? "The Anthropic API key was refused — check AnthropicApiKey in Encore Cloud."
      : status === 429 || status === 529 || (status ?? 0) >= 500
        ? "Claude is busy right now. Try again in a minute."
        : status === 400
          ? "Claude couldn't take that message (it may be too large, or an image it can't read). Try again without the attachment."
          : "Something went wrong getting the reply. Try again.";
    await finish(chatId, "failed", msg).catch(() => {});
  }
}
