import type { Recipe } from "../driver";
import { npmTool } from "../install";

const VERSION = "1.19.5";

/**
 * OpenCode downloads the live models.dev list while it starts, so whether a
 * model exists depended on a race with that download. Use the list bundled
 * with the pinned version instead.
 */
const PINNED_MODELS = { OPENCODE_DISABLE_MODELS_FETCH: "1" };

/** OpenCode on the Anthropic route, with the opencode.json the banner prints. */
export const opencode: Recipe = {
  name: "opencode/anthropic",
  choice: { agent: "opencode", provider: "anthropic" },
  install: () => npmTool("opencode", "opencode-ai", VERSION),
  env: ({ key }) => ({ ANTHROPIC_API_KEY: key, ...PINNED_MODELS }),
  promptArgs: (prompt) => ["run", prompt],
  modelPath: /^\/v1\/messages$/,
};

/** OpenCode on the OpenAI API key route (Responses API). */
export const opencodeOpenAI: Recipe = {
  ...opencode,
  name: "opencode/openai",
  choice: { agent: "opencode", provider: "openai" },
  env: ({ key }) => ({ OPENAI_API_KEY: key, ...PINNED_MODELS }),
  modelPath: /^\/v1\/(responses|chat\/completions)$/,
};
