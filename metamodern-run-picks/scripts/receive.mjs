/** The Claude Code and Codex hook. Passes on a reference to a submitted snapshot, never the person's words. */
import { receive } from './lib/delivery.mjs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { session_id, hook_event_name, agent_id, agent_type } = JSON.parse(Buffer.concat(chunks));
// Subagents never take a submission meant for the conversation that asked.
const supported = ['PostToolUse', 'Stop', 'UserPromptSubmit'].includes(hook_event_name) && !agent_id && !agent_type;
const text = supported ? (await receive(session_id)).join('\n') : '';
if (!text) console.log('{}');
else if (hook_event_name === 'Stop') console.log(JSON.stringify({ decision: 'block', reason: text }));
else console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: hook_event_name, additionalContext: text } }));
