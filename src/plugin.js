import http from "node:http";
import { spawn } from "node:child_process";
import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { SessionStore } from "./sessions.js";
import { sessionImage, overviewImage, backImage } from "./render.js";
import { setLanguage, t } from "./i18n.js";
import { PORT, hooksStatus, writeHooks } from "./hooks.js";

const PLUGIN = "io.sessioncontrol.claudecode";

const log = streamDeck.logger;
setLanguage(streamDeck.info?.application?.language);
const store = new SessionStore();

/** Whether the Claude Code hooks are set up; re-checked regularly and after every change. */
let hooksReady = hooksStatus().installed;
function refreshHooks() {
	const ready = hooksStatus().installed;
	if (ready !== hooksReady) {
		hooksReady = ready;
		lastImg.clear();
		renderAll();
	}
	return ready;
}

// ---------------------------------------------------------------- jumping

function openUrl(url) {
	// ShellExecute (via url.dll) hands claude:// links to the desktop app.
	// Note: explorer.exe <url> does NOT work here, it just opens "Documents".
	log.info(`open ${url}`);
	const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
		stdio: ["ignore", "pipe", "pipe"],
		windowsHide: true,
	});
	let out = "";
	child.stdout.on("data", (d) => (out += d));
	child.stderr.on("data", (d) => (out += d));
	child.on("error", (err) => log.error(`open failed: ${err}`));
	child.on("exit", (code) => log.info(`open exit ${code}${out.trim() ? `: ${out.trim()}` : ""}`));
}

function jumpTo(session) {
	log.info(`jump -> ${session ? `"${session.title}" [${session.state}] ${session.localId ?? "no localId"}` : "nothing"}`);
	if (session?.localId) {
		openUrl(`claude://code/continue?session=${session.localId}`);
		store.markSeen(session.key);
	} else {
		// Terminal session or unknown id: let the app pick the session that needs input.
		openUrl("claude://code/needs-input");
	}
}

// ---------------------------------------------------------------- slots

/** session key -> slot index (sticky so keys don't jump around) */
const slotOf = new Map();

function slotKeys(action) {
	// Visible session keys in reading order: device, row, column.
	return [...action.actions]
		.filter((a) => a.isKey())
		.sort((a, b) => {
			const ca = a.coordinates ?? { row: 99, column: 99 };
			const cb = b.coordinates ?? { row: 99, column: 99 };
			return a.device.id.localeCompare(b.device.id) || ca.row - cb.row || ca.column - cb.column;
		});
}

function assignSlots(slotCount) {
	const sessions = store.list();
	const alive = new Set(sessions.map((s) => s.key));
	for (const [key, slot] of slotOf) if (!alive.has(key) || slot >= slotCount) slotOf.delete(key);
	const used = new Set(slotOf.values());
	const unassigned = sessions.filter((s) => !slotOf.has(s.key));
	// Waiting sessions get a free key first.
	unassigned.sort((a, b) => (a.state === "waiting" ? 0 : 1) - (b.state === "waiting" ? 0 : 1));
	for (const s of unassigned) {
		let free = -1;
		for (let i = 0; i < slotCount; i++) if (!used.has(i)) { free = i; break; }
		if (free === -1 && s.state === "waiting") {
			// No free key: replace an idle session so a waiting one is always visible.
			const victim = [...slotOf].find(([k]) => store.sessions.get(k)?.state === "idle");
			if (victim) { slotOf.delete(victim[0]); free = victim[1]; }
		}
		if (free === -1) continue;
		slotOf.set(s.key, free);
		used.add(free);
	}
	const bySlot = new Array(slotCount).fill(undefined);
	for (const [key, slot] of slotOf) bySlot[slot] = store.sessions.get(key);
	return bySlot;
}

// ---------------------------------------------------------------- actions

let blinkOn = true;
/** action id -> last image sent (avoid redundant setImage calls) */
const lastImg = new Map();
/** action id -> display settings of a session key (see SESSION_DEFAULTS in render.js) */
const sessionSettings = new Map();

class SessionAction extends SingletonAction {
	manifestId = `${PLUGIN}.session`;

	render() {
		const keys = slotKeys(this);
		const bySlot = assignSlots(keys.length);
		keys.forEach((a, i) => {
			const img = sessionImage(bySlot[i], { blinkOn, slot: i, options: sessionSettings.get(a.id), setup: !hooksReady });
			if (lastImg.get(a.id) !== img) {
				lastImg.set(a.id, img);
				a.setImage(img).catch(() => {});
				a.setTitle("").catch(() => {});
			}
		});
		this.bySlot = bySlot;
		this.keys = keys;
	}

	onWillAppear(ev) {
		sessionSettings.set(ev.action.id, ev.payload.settings ?? {});
		lastImg.delete(ev.action.id);
		setTimeout(() => this.render(), 50);
	}
	onWillDisappear(ev) {
		sessionSettings.delete(ev.action.id);
		setTimeout(() => this.render(), 50);
	}
	onDidReceiveSettings(ev) {
		sessionSettings.set(ev.action.id, ev.payload.settings ?? {});
		this.render();
	}

	onKeyDown(ev) {
		this.render();
		const i = (this.keys ?? []).findIndex((a) => a.id === ev.action.id);
		log.info(`keyDown session key ${ev.action.id} at ${JSON.stringify(ev.action.coordinates)} -> slot ${i}`);
		const s = i >= 0 ? this.bySlot?.[i] : undefined;
		if (s) jumpTo(s);
		else ev.action.showAlert().catch(() => {});
	}
}

const PROFILE = "profiles/Claude";

/**
 * action id -> settings of overview keys
 * ({ idle: "profile"|"last"|"none", page?: number (1-based, profile only), inProfile?: true })
 */
const overviewSettings = new Map();

/** 0-based page index for switchToProfile, or undefined for "the page shown last time". */
function profilePage(settings) {
	const p = Number(settings.page);
	return Number.isInteger(p) && p >= 1 && p <= 99 ? p - 1 : undefined;
}

function idleHint(settings) {
	if (!hooksReady) return t("setup");
	if (settings.inProfile) return `◀ ${t("back")}`;
	const idle = settings.idle ?? "profile";
	if (idle === "profile") {
		const page = profilePage(settings);
		return page === undefined ? t("toProfile") : `${t("toPage")} ${page + 1}`;
	}
	return { last: t("toLast"), none: "" }[idle] ?? "";
}

class OverviewAction extends SingletonAction {
	manifestId = `${PLUGIN}.waiting`;

	render() {
		const list = store.list();
		const waiting = store.waiting();
		const counts = {
			waiting: waiting.length,
			working: list.filter((s) => s.state === "working").length,
			done: list.filter((s) => s.state === "done").length,
			oldestWaitingSince: waiting[0]?.waitingSince,
		};
		for (const a of this.actions) {
			const img = overviewImage({ ...counts, idleHint: idleHint(overviewSettings.get(a.id) ?? {}) }, { blinkOn });
			if (lastImg.get(a.id) === img) continue;
			lastImg.set(a.id, img);
			a.setImage(img).catch(() => {});
			a.setTitle("").catch(() => {});
		}
	}

	onWillAppear(ev) {
		overviewSettings.set(ev.action.id, ev.payload.settings ?? {});
		lastImg.delete(ev.action.id);
		setTimeout(() => this.render(), 50);
	}

	onDidReceiveSettings(ev) {
		overviewSettings.set(ev.action.id, ev.payload.settings ?? {});
		this.render();
	}

	async onKeyDown(ev) {
		const settings = overviewSettings.get(ev.action.id) ?? {};
		const deviceId = ev.action.device.id;

		// Optional: with something waiting, open the Claude profile (session keys) instead of the chat.
		// Inside the profile itself this makes no sense, so there it always jumps to the session.
		if (settings.onWaiting === "profile" && !settings.inProfile && store.waiting().length > 0) {
			log.info(`overview waiting press -> profile page ${profilePage(settings) ?? "last"}`);
			return streamDeck.profiles.switchToProfile(deviceId, PROFILE, profilePage(settings)).catch((err) => {
				log.error(`switch to profile failed: ${err}`);
				ev.action.showAlert().catch(() => {});
			});
		}

		const target =
			store.waiting()[0] ??
			store.list().filter((s) => s.state === "done").sort((a, b) => b.updatedAt - a.updatedAt)[0];
		if (target) return jumpTo(target);

		log.info(`overview idle press: ${JSON.stringify(settings)}`);
		try {
			if (settings.inProfile) await streamDeck.profiles.switchToProfile(deviceId);
			else if ((settings.idle ?? "profile") === "profile")
				await streamDeck.profiles.switchToProfile(deviceId, PROFILE, profilePage(settings));
			else if (settings.idle === "last") openUrl("claude://code/continue?session=last");
			else await ev.action.showOk();
		} catch (err) {
			log.error(`overview idle action failed: ${err}`);
			ev.action.showAlert().catch(() => {});
		}
	}
}

class BackAction extends SingletonAction {
	manifestId = `${PLUGIN}.back`;

	onWillAppear(ev) {
		ev.action.setImage(backImage()).catch(() => {});
	}

	async onKeyDown(ev) {
		await streamDeck.profiles.switchToProfile(ev.action.device.id).catch((err) => log.error(`back failed: ${err}`));
	}
}

const sessionAction = new SessionAction();
const overviewAction = new OverviewAction();
streamDeck.actions.registerAction(sessionAction);
streamDeck.actions.registerAction(overviewAction);
streamDeck.actions.registerAction(new BackAction());

function renderAll() {
	sessionAction.render();
	overviewAction.render();
}
store.on("change", renderAll);
store.on("tick", renderAll);
setInterval(refreshHooks, 15_000);

// ---------------------------------------------------------------- setup (key settings)

/**
 * Messages from the property inspectors (ui/*.html):
 *   { cmd: "hooks-status" }                -> reply with the current state
 *   { cmd: "hooks-install" | "hooks-uninstall" } -> change ~/.claude/settings.json, then reply
 * Reply: { cmd: "hooks", installed: boolean, error?: string, backup?: string }
 */
streamDeck.ui.onSendToPlugin(async (ev) => {
	const msg = ev.payload ?? {};
	if (typeof msg !== "object" || !String(msg.cmd ?? "").startsWith("hooks")) return;
	const reply = { cmd: "hooks", installed: false };
	try {
		if (msg.cmd === "hooks-install" || msg.cmd === "hooks-uninstall") {
			const { backup } = writeHooks(msg.cmd === "hooks-install" ? "install" : "uninstall");
			log.info(`${msg.cmd} done${backup ? `, backup ${backup}` : ""}`);
			if (backup) reply.backup = backup;
		}
	} catch (err) {
		log.error(`${msg.cmd} failed: ${err}`);
		reply.error = String(err?.message ?? err);
	}
	reply.installed = refreshHooks();
	await streamDeck.ui.sendToPropertyInspector(reply).catch(() => {});
});

// Blink waiting keys (only re-renders when something is waiting).
setInterval(() => {
	blinkOn = !blinkOn;
	if (store.waiting().length > 0) renderAll();
	else blinkOn = true;
}, 700);

// ---------------------------------------------------------------- hook receiver

const server = http.createServer((req, res) => {
	if (req.method !== "POST" || !req.url?.startsWith("/hook")) {
		res.writeHead(404).end();
		return;
	}
	let body = "";
	req.setEncoding("utf8");
	req.on("data", (chunk) => {
		body += chunk;
		if (body.length > 2_000_000) req.destroy();
	});
	req.on("end", () => {
		// Answer immediately with an empty 200: never influences Claude's decisions.
		res.writeHead(200).end();
		try {
			const ev = JSON.parse(body);
			const host = req.headers["x-claude-host-session"];
			store.handleHook(ev, Array.isArray(host) ? host[0] : host || undefined);
		} catch (err) {
			log.warn(`bad hook payload: ${err}`);
		}
	});
});
server.on("error", (err) => log.error(`hook server: ${err}`));
server.listen(PORT, "127.0.0.1", () => log.info(`hook server on 127.0.0.1:${PORT}`));

streamDeck.connect();
