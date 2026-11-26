// Adds, removes and checks the Session Control HTTP hooks in ~/.claude/settings.json.
// Used by the plugin (setup button in the key settings) and by scripts/hooks.mjs.
// Only entries pointing at our local URL are touched; everything else stays as it is.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const PORT = 47321;
export const HOOK_URL = `http://127.0.0.1:${PORT}/hook`;
export const SETTINGS_FILE = path.join(os.homedir(), ".claude", "settings.json");

const EVENTS = [
	"UserPromptSubmit",
	"PreToolUse",
	"PermissionRequest",
	"PermissionDenied",
	"PostToolUse",
	"PostToolUseFailure",
	"Notification",
	"Elicitation",
	"ElicitationResult",
	"Stop",
	"StopFailure",
	"SessionEnd",
];

const isOurs = (h) => h?.type === "http" && typeof h.url === "string" && h.url.startsWith(HOOK_URL);

function read(file) {
	if (!fs.existsSync(file)) return { raw: "", settings: {} };
	const raw = fs.readFileSync(file, "utf8");
	// A settings file we cannot parse is never overwritten.
	const settings = raw.trim() ? JSON.parse(raw) : {};
	if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw new Error("settings.json is not a JSON object");
	return { raw, settings };
}

/** @returns {{ installed: boolean, missing: string[], file: string }} */
export function hooksStatus(file = SETTINGS_FILE) {
	let settings = {};
	try {
		settings = read(file).settings;
	} catch {
		return { installed: false, missing: [...EVENTS], file, unreadable: true };
	}
	const missing = EVENTS.filter((e) => !(settings.hooks?.[e] ?? []).some((g) => (g?.hooks ?? []).some(isOurs)));
	return { installed: missing.length === 0, missing, file };
}

/**
 * @param {"install"|"uninstall"} mode
 * @returns {{ file: string, backup?: string }}
 */
export function writeHooks(mode, file = SETTINGS_FILE) {
	const { raw, settings } = read(file);
	let backup;
	if (raw) {
		backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
		fs.writeFileSync(backup, raw);
	}

	// Remove our previous entries (keeps everything else untouched).
	settings.hooks ??= {};
	for (const [event, groups] of Object.entries(settings.hooks)) {
		if (!Array.isArray(groups)) continue;
		const kept = groups
			.map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h)) }))
			.filter((g) => g.hooks.length > 0);
		if (kept.length) settings.hooks[event] = kept;
		else delete settings.hooks[event];
	}

	if (mode === "install") {
		for (const event of EVENTS) {
			(settings.hooks[event] ??= []).push({
				hooks: [
					{
						type: "http",
						url: HOOK_URL,
						timeout: 2,
						headers: { "X-Claude-Host-Session": "$CLAUDE_CODE_HOST_SESSION_ID" },
						allowedEnvVars: ["CLAUDE_CODE_HOST_SESSION_ID"],
					},
				],
			});
		}
	}
	if (Object.keys(settings.hooks).length === 0) delete settings.hooks;

	fs.mkdirSync(path.dirname(file), { recursive: true });
	// Write to a temp file first so a crash never leaves a half-written settings.json.
	const tmp = `${file}.tmp-${process.pid}`;
	fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n");
	fs.renameSync(tmp, file);
	return { file, backup };
}
