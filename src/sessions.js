// Session store: turns Claude Code hook events (plus the files Claude Code and the
// desktop app keep on disk) into per-session status.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EventEmitter } from "node:events";
import { t } from "./i18n.js";

const HOME = os.homedir();
const DESKTOP_SESSIONS_DIR = path.join(
	process.env.APPDATA ?? path.join(HOME, "AppData", "Roaming"),
	"Claude",
	"claude-code-sessions",
);
/** Claude Code writes one <pid>.json per running session here (status busy/idle/waiting/blocked). */
const LIVE_SESSIONS_DIR = path.join(HOME, ".claude", "sessions");
const PROJECTS_DIR = path.join(HOME, ".claude", "projects");

/** Stays "done" (green) this long after Claude finished, then turns "idle". */
const DONE_TO_IDLE_MS = 15 * 60 * 1000;
/** Sessions without any activity for this long disappear from the deck. */
const FORGET_AFTER_MS = 4 * 60 * 60 * 1000;
/** At startup, desktop sessions active within this window are shown. */
const SEED_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Sessions the desktop app marks as waiting for you are shown up to this old. */
const NEEDS_YOU_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** How much of a transcript's tail is read to find the last token usage. */
const TRANSCRIPT_TAIL_BYTES = 512 * 1024;

/** Tools that mean "Claude is asking you something", not "Claude is working". */
const QUESTION_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode"]);
const WAITING_NOTIFICATIONS = new Set([
	"permission_prompt",
	"elicitation_dialog",
	"elicitation_url_dialog",
	"agent_needs_input",
]);

/**
 * @typedef {"waiting"|"working"|"done"|"idle"|"error"} SessionState
 * @typedef {{
 *   key: string, cliId?: string, localId?: string, title: string, cwd?: string,
 *   state: SessionState, detail?: string, waitingSince?: number,
 *   updatedAt: number, createdAt: number, archived?: boolean,
 *   model?: string, effort?: string, mode?: string,
 *   transcriptPath?: string, contextTokens?: number, contextMax?: number,
 *   live?: boolean
 * }} Session
 */

export class SessionStore extends EventEmitter {
	/** @type {Map<string, Session>} keyed by CLI session id */
	sessions = new Map();
	/** cliSessionId -> desktop metadata */
	desktopIndex = new Map();
	/** cliSessionId -> live process status */
	liveIndex = new Map();
	/** transcript path -> { mtimeMs, size, tokens, model } */
	transcriptCache = new Map();

	constructor() {
		super();
		this.refreshDesktopIndex();
		this.refreshLiveIndex();
		this.seed();
		this.tick();
		setInterval(() => this.tick(), 3000).unref?.();
	}

	// ------------------------------------------------------------ disk readers

	/** Reads the desktop app's session files (title, local id, model, archived flag). */
	refreshDesktopIndex() {
		const next = new Map();
		for (const file of walk(DESKTOP_SESSIONS_DIR, 3, (n) => n.startsWith("local_") && n.endsWith(".json"))) {
			const j = readJson(file);
			if (!j?.cliSessionId || !j.sessionId) continue;
			next.set(j.cliSessionId, {
				localId: j.sessionId,
				title: j.title || path.basename(j.cwd || "") || "Session",
				archived: !!j.isArchived,
				lastActivityAt: j.lastActivityAt ?? 0,
				createdAt: j.createdAt ?? 0,
				cwd: j.cwd,
				model: j.model,
				effort: j.effort,
				mode: j.permissionMode,
				...needsYou(j),
			});
		}
		this.desktopIndex = next;
		this.lastDesktopRefresh = Date.now();
	}

	/** Reads ~/.claude/sessions/<pid>.json: which sessions are running and their status. */
	refreshLiveIndex() {
		const next = new Map();
		for (const file of walk(LIVE_SESSIONS_DIR, 0, (n) => /^\d+\.json$/.test(n))) {
			const j = readJson(file);
			if (!j?.sessionId) continue;
			next.set(j.sessionId, {
				status: j.status,
				statusUpdatedAt: j.statusUpdatedAt ?? j.updatedAt ?? 0,
				name: j.nameSource === "user" ? j.name : undefined,
				hostSessionId: j.hostSessionId,
				cwd: j.cwd,
				startedAt: j.startedAt ?? 0,
			});
		}
		this.liveIndex = next;
	}

	seed() {
		const now = Date.now();
		for (const [cliId, d] of this.desktopIndex) {
			if (d.archived) continue;
			const live = this.liveIndex.get(cliId);
			if (!live && now - d.lastActivityAt > SEED_WINDOW_MS && !d.needsYou) continue;
			// Running sessions start at 0 so the live status file decides their state.
			this.ensure(cliId, d.createdAt || d.lastActivityAt, live ? 0 : d.lastActivityAt);
		}
		// Running terminal sessions (not from the desktop app).
		for (const [cliId, l] of this.liveIndex) {
			if (!this.sessions.has(cliId) && !this.desktopIndex.has(cliId)) this.ensure(cliId, l.startedAt, 0);
		}
		for (const s of this.sessions.values()) this.applyMeta(s);
	}

	ensure(cliId, createdAt = Date.now(), updatedAt = 0) {
		let s = this.sessions.get(cliId);
		if (!s) {
			s = { key: cliId, cliId, title: "", state: "idle", updatedAt, createdAt };
			this.sessions.set(cliId, s);
		}
		return s;
	}

	// ------------------------------------------------------------ hook events

	/**
	 * Applies one hook event.
	 * @param {any} ev hook JSON body
	 * @param {string|undefined} hostSessionId value of CLAUDE_CODE_HOST_SESSION_ID (desktop app only)
	 */
	handleHook(ev, hostSessionId) {
		const cliId = ev?.session_id;
		const name = ev?.hook_event_name;
		if (!cliId || !name) return;
		const now = Date.now();

		if (name === "SessionEnd") {
			if (this.sessions.has(cliId) && ev.reason !== "resume") {
				this.sessions.delete(cliId);
				this.emit("change");
			}
			return;
		}
		const s = this.ensure(cliId, now, now);
		if (hostSessionId && /^local_[A-Za-z0-9-]{1,64}$/.test(hostSessionId)) s.localId = hostSessionId;
		if (ev.cwd) s.cwd = ev.cwd;
		if (ev.transcript_path) s.transcriptPath = ev.transcript_path;
		if (ev.permission_mode) s.mode = ev.permission_mode;
		if (ev.effort?.level) s.effort = ev.effort.level;
		this.applyMeta(s);

		const fromSubagent = !!ev.agent_id;
		const setWaiting = (detail) => {
			if (s.state !== "waiting") s.waitingSince = now;
			s.state = "waiting";
			s.detail = detail;
		};
		const setWorking = (detail) => {
			// A subagent's normal activity must not hide that the main thread waits for you.
			if (fromSubagent && s.state === "waiting") return;
			s.state = "working";
			s.detail = detail;
			s.waitingSince = undefined;
		};

		switch (name) {
			case "UserPromptSubmit":
				s.state = "working";
				s.detail = t("thinking");
				s.waitingSince = undefined;
				break;
			case "PreToolUse":
				if (QUESTION_TOOLS.has(ev.tool_name)) setWaiting(t(ev.tool_name === "ExitPlanMode" ? "reviewPlan" : "question"));
				else setWorking(shortTool(ev.tool_name));
				break;
			case "PermissionRequest":
				setWaiting(`${t("approval")}: ${shortTool(ev.tool_name)}`);
				break;
			case "Notification":
				if (WAITING_NOTIFICATIONS.has(ev.notification_type) && s.state !== "waiting") {
					setWaiting(t(ev.notification_type === "permission_prompt" ? "approval" : "input"));
				}
				break;
			case "Elicitation":
				setWaiting(t("input"));
				break;
			case "PostToolUse":
			case "PostToolUseFailure":
			case "PermissionDenied":
			case "ElicitationResult":
				setWorking(s.state === "waiting" ? t("busy") : s.detail);
				break;
			case "Stop":
				if (!fromSubagent) {
					s.state = "done";
					s.detail = t("yourTurn");
					s.waitingSince = undefined;
				}
				break;
			case "StopFailure":
				s.state = "error";
				s.detail = t("failed");
				break;
			default:
				break;
		}
		s.updatedAt = now;
		if (name === "Stop" || name === "UserPromptSubmit") this.updateContext(s);
		this.emit("change");
	}

	// ------------------------------------------------------------ enrichment

	applyMeta(s) {
		let d = s.cliId ? this.desktopIndex.get(s.cliId) : undefined;
		if (!d && s.localId && Date.now() - (this.lastDesktopRefresh ?? 0) > 2000) {
			// New desktop session not yet indexed: refresh (throttled).
			this.refreshDesktopIndex();
			d = s.cliId ? this.desktopIndex.get(s.cliId) : undefined;
		}
		const live = s.cliId ? this.liveIndex.get(s.cliId) : undefined;
		if (d) {
			s.localId = s.localId ?? d.localId;
			s.title = d.title;
			s.archived = d.archived;
			s.model = d.model ?? s.model;
			s.effort = d.effort ?? s.effort;
			s.mode = d.mode ?? s.mode;
			s.cwd = s.cwd ?? d.cwd;
		}
		if (live) {
			s.localId = s.localId ?? (live.hostSessionId || undefined);
			if (live.name) s.title = live.name; // a name you gave the session wins
			s.cwd = s.cwd ?? live.cwd;
		}
		s.live = !!live;
		if (!s.title) s.title = s.cwd ? path.basename(s.cwd) : "Session";
	}

	/**
	 * Uses the live status file when it is newer than the last hook we saw.
	 * Keeps keys correct after a plugin restart or if a hook got lost.
	 */
	reconcileLive(s, now) {
		const live = s.cliId ? this.liveIndex.get(s.cliId) : undefined;
		// Hooks are more precise (tool names, permission details); only trust the status
		// file when it is clearly newer than the last hook event.
		if (!live || !live.statusUpdatedAt || live.statusUpdatedAt <= s.updatedAt + 3000) return;
		switch (live.status) {
			case "busy":
				if (s.state !== "working") {
					s.state = "working";
					s.detail = t("busy");
					s.waitingSince = undefined;
				}
				break;
			case "waiting":
			case "blocked":
				if (s.state !== "waiting") {
					s.state = "waiting";
					s.detail = t("input");
					s.waitingSince = live.statusUpdatedAt;
				}
				break;
			case "idle":
				if (s.state === "working" || s.state === "waiting") {
					s.state = "done";
					s.detail = t("yourTurn");
					s.waitingSince = undefined;
				}
				break;
			default:
				return;
		}
		s.updatedAt = live.statusUpdatedAt;
	}

	/**
	 * For sessions without a running process, the desktop app's own marker decides whether
	 * they wait for you: its post-turn summary says "blocked" and you have not looked since.
	 * Running sessions are left to hooks and the live status file.
	 */
	reconcileDesktop(s) {
		if (s.live) return;
		const d = s.cliId ? this.desktopIndex.get(s.cliId) : undefined;
		if (!d) return;
		if (d.needsYou) {
			// Only if nothing newer (a hook) has happened since that turn ended.
			if (s.state === "waiting" || s.updatedAt > d.turnEndedAt + 3000) return;
			s.state = "waiting";
			s.detail = t(d.asksQuestion ? "question" : "yourTurn");
			s.waitingSince = d.turnEndedAt;
			s.updatedAt = d.turnEndedAt;
			s.waitingFromApp = true;
		} else if (s.waitingFromApp) {
			// You opened the session in the app: no longer waiting.
			s.waitingFromApp = false;
			if (s.state === "waiting") {
				s.state = "idle";
				s.detail = undefined;
				s.waitingSince = undefined;
			}
		}
	}

	/** Reads the context size from the newest main-thread usage in the transcript. */
	updateContext(s) {
		const file = s.transcriptPath ?? this.findTranscript(s.cliId);
		if (!file) return;
		s.transcriptPath = file;
		let st;
		try {
			st = fs.statSync(file);
		} catch {
			return;
		}
		let c = this.transcriptCache.get(file);
		if (!c || c.mtimeMs !== st.mtimeMs || c.size !== st.size) {
			c = { mtimeMs: st.mtimeMs, size: st.size, ...lastUsage(file, st.size) };
			this.transcriptCache.set(file, c);
		}
		if (c.tokens !== undefined) s.contextTokens = c.tokens;
		s.contextMax = contextWindow(s.model ?? c.model);
	}

	findTranscript(cliId) {
		if (!cliId) return undefined;
		let dirs;
		try {
			dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true });
		} catch {
			return undefined;
		}
		for (const d of dirs) {
			if (!d.isDirectory()) continue;
			const p = path.join(PROJECTS_DIR, d.name, `${cliId}.jsonl`);
			if (fs.existsSync(p)) return p;
		}
		return undefined;
	}

	// ------------------------------------------------------------ housekeeping

	/** Called when the user jumps into a session: green "your turn" becomes seen. */
	markSeen(key) {
		const s = this.sessions.get(key);
		if (s && s.state === "done") {
			s.state = "idle";
			s.detail = undefined;
			this.emit("change");
		}
	}

	tick() {
		const now = Date.now();
		this.refreshDesktopIndex();
		this.refreshLiveIndex();
		// Newly started sessions show up even before their first hook.
		for (const [cliId, l] of this.liveIndex) {
			if (!this.sessions.has(cliId) && now - l.statusUpdatedAt < SEED_WINDOW_MS) this.ensure(cliId, l.startedAt || now, 0);
		}
		// Sessions the desktop app marks as waiting for you (e.g. after a restart, no process running).
		for (const [cliId, d] of this.desktopIndex) {
			if (d.needsYou && !d.archived && !this.sessions.has(cliId)) this.ensure(cliId, d.createdAt || d.lastActivityAt, 0);
		}
		let changed = false;
		for (const [key, s] of this.sessions) {
			const before = fingerprint(s);
			this.applyMeta(s);
			this.reconcileLive(s, now);
			this.reconcileDesktop(s);
			this.updateContext(s);
			const lastSeen = Math.max(s.updatedAt, this.desktopIndex.get(key)?.lastActivityAt ?? 0);
			const stillNeedsYou = this.desktopIndex.get(key)?.needsYou;
			if (s.archived || (!s.live && !stillNeedsYou && now - lastSeen > FORGET_AFTER_MS)) {
				this.sessions.delete(key);
				changed = true;
				continue;
			}
			if (s.state === "done" && now - s.updatedAt > DONE_TO_IDLE_MS) {
				s.state = "idle";
				s.detail = undefined;
			}
			if (before !== fingerprint(s)) changed = true;
		}
		if (changed) this.emit("change");
		this.emit("tick");
	}

	/** Sessions in a stable order (first seen first). */
	list() {
		return [...this.sessions.values()].sort((a, b) => a.createdAt - b.createdAt);
	}

	/** Waiting sessions, longest waiting first. */
	waiting() {
		return this.list()
			.filter((s) => s.state === "waiting")
			.sort((a, b) => (a.waitingSince ?? 0) - (b.waitingSince ?? 0));
	}
}

// ---------------------------------------------------------------- helpers

function fingerprint(s) {
	return [s.title, s.state, s.detail, s.archived, s.model, s.effort, s.mode, s.contextTokens, s.live].join("|");
}

/** Context window by model id; all Claude 4.6+ / 5.x models have 1M, older ones 200K. */
export function contextWindow(model = "") {
	if (/haiku-4|sonnet-4-5|opus-4-5|opus-4-1|opus-4-0|sonnet-4-0|claude-3/.test(model)) return 200_000;
	return 1_000_000;
}

/** Scans the transcript tail backwards for the newest main-thread assistant usage. */
function lastUsage(file, size) {
	const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES);
	let text;
	try {
		const fd = fs.openSync(file, "r");
		const buf = Buffer.alloc(size - start);
		fs.readSync(fd, buf, 0, buf.length, start);
		fs.closeSync(fd);
		text = buf.toString("utf8");
	} catch {
		return {};
	}
	const lines = text.split("\n");
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i];
		if (!line.includes('"usage"') || line.includes('"isSidechain":true')) continue;
		try {
			const j = JSON.parse(line);
			const u = j?.message?.usage;
			if (j.type !== "assistant" || !u) continue;
			const tokens =
				(u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
			return { tokens, model: j.message.model };
		} catch {
			/* partial first line */
		}
	}
	return {};
}

/**
 * Whether the desktop app shows this session as waiting for you: the summary of its last
 * turn is current, says "blocked", and the session was not focused after that turn ended.
 * @returns {{ needsYou: boolean, turnEndedAt: number, asksQuestion: boolean }}
 */
export function needsYou(j, now = Date.now()) {
	const p = j?.postTurnSummary;
	const turnEndedAt = j?.lastTurnEdgeAt ?? j?.lastActivityAt ?? 0;
	const current = !!p && !!j.postTurnSummaryFor && j.postTurnSummaryFor === j.lastAssistantUuid;
	const yes =
		current &&
		p.status_category === "blocked" &&
		!j.isArchived &&
		turnEndedAt > (j.lastFocusedAt ?? 0) &&
		now - turnEndedAt < NEEDS_YOU_WINDOW_MS;
	return { needsYou: yes, turnEndedAt, asksQuestion: /\?\s*$/.test(String(p?.needs_action ?? p?.status_detail ?? "")) };
}

function shortTool(name = "") {
	if (name.startsWith("mcp__")) return name.split("__").pop() ?? name;
	return name;
}

function readJson(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined; // file being written, ignore
	}
}

function* walk(dir, depth, match) {
	let entries;
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const e of entries) {
		const p = path.join(dir, e.name);
		if (e.isDirectory() && depth > 0) yield* walk(p, depth - 1, match);
		else if (e.isFile() && match(e.name)) yield p;
	}
}
