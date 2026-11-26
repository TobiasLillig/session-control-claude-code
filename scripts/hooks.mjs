// Adds (or removes) the Session Control HTTP hooks in ~/.claude/settings.json.
//   node scripts/hooks.mjs install
//   node scripts/hooks.mjs uninstall
//   node scripts/hooks.mjs status
// The plugin offers the same as a button in the key settings (src/hooks.js).
import { hooksStatus, writeHooks } from "../src/hooks.js";

const mode = process.argv[2];
if (mode === "status") {
	const s = hooksStatus();
	console.log(s.installed ? `Installed in ${s.file}` : `Not installed (missing: ${s.missing.join(", ")})`);
	process.exit(0);
}
if (mode !== "install" && mode !== "uninstall") {
	console.error("usage: node scripts/hooks.mjs install|uninstall|status");
	process.exit(1);
}
const { file, backup } = writeHooks(mode);
console.log(`${mode === "install" ? "Installed" : "Removed"} Session Control hooks in ${file}`);
if (backup) console.log(`Backup: ${backup}`);
