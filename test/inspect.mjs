import { SessionStore } from "../src/sessions.js";
const s = new SessionStore(); s.tick();
for (const x of s.list()) console.log(`${x.title} | ${x.state} | ${x.model} ${x.effort} ${x.mode} | ctx ${x.contextTokens}/${x.contextMax} | live ${x.live}`);
process.exit(0);
