export const MODEL = 'gpt-6.2-sol';
export const EFFORT = 'high';

/** Disables Codex agent tools so untrusted attachment text cannot read local files or run shell commands. */
const DISABLED_FEATURES: readonly string[] = [
  'shell_tool', 'unified_exec', 'unified_exec_tty', 'view_image',
  'multi_agent', 'multi_agent_v2', 'apps', 'plugins', 'hooks',
  'browser_use', 'computer_use', 'image_generation', 'code_mode_host',
  'sleep_tool', 'goals', 'pets',
];
export const DISABLE_TOOLS: readonly string[] = DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]);

/**
 * Environment variables that can redirect the account, provider or endpoint away from the logged-in Codex CLI.
 * `CODEX_HOME` stays because it specifies where the login is kept.
 */
const OTHER_ACCOUNT = /^(?:OPENAI|CODEX|ANTHROPIC|CLAUDE_CODE)_/;
const KEPT_CODEX_VARS: readonly string[] = ['CODEX_HOME'];

export const withoutOtherAccounts = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(
  Object.entries(env).filter(([name]) => KEPT_CODEX_VARS.includes(name) || !OTHER_ACCOUNT.test(name)),
);
