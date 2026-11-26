// Key images as SVG data URIs (144x144, scaled by Stream Deck).

export const COLORS = {
	waiting: "#D7263D",
	waitingDim: "#5A0F1A",
	working: "#E09F1F",
	done: "#2E9E5B",
	idle: "#2B2F36",
	error: "#7B3FA0",
	empty: "#000000",
};

import { t } from "./i18n.js";

const STATES = new Set(["waiting", "working", "done", "idle", "error"]);

/**
 * Per-key display options, set in the key's property inspector (ui/session.html).
 * Every field is optional; missing fields fall back to these defaults.
 */
export const SESSION_DEFAULTS = {
	meta: true, // model · effort · mode line
	context: true, // context bar + percent
	detail: true, // second line in the status band (tool, "still seit …")
	waitTime: true, // "WARTET · 2m"
	size: "normal", // "normal" | "large"
};

/** Merges stored key settings over the defaults (unknown keys are ignored). */
export function sessionOptions(settings = {}) {
	const o = { ...SESSION_DEFAULTS };
	for (const k of ["meta", "context", "detail", "waitTime"]) if (typeof settings[k] === "boolean") o[k] = settings[k];
	if (settings.size === "large") o.size = "large";
	return o;
}

/**
 * Layout (144x144):
 *   y  0-62  title (1-2 lines, centred; uses the space down to 92 when meta and bar are off)
 *   y 62-74  model · effort · mode   (optional)
 *   y 80-88  context bar + percent   (optional)
 *   y 96-144 status band (label, detail)
 * @param {import("./sessions.js").Session | undefined} s
 * @param {{ blinkOn: boolean, slot: number, options?: Partial<typeof SESSION_DEFAULTS>, setup?: boolean }} opts
 */
export function sessionImage(s, { blinkOn, slot, options, setup }) {
	const o = sessionOptions(options);
	if (!s && setup) {
		// Hooks not installed yet: tell new users where to start.
		return svg(COLORS.idle, [
			text(72, 62, "⚙", 34, "#AAA"),
			text(72, 100, t("setupLine1"), 17, "#FFF", 700),
			text(72, 122, t("setupLine2"), 12, "#AAA"),
		]);
	}
	if (!s) {
		return svg(COLORS.empty, [
			text(72, 82, "–", 40, "#444"),
			text(72, 130, `Slot ${slot + 1}`, 16, "#444"),
		]);
	}
	let bg = COLORS[s.state] ?? COLORS.idle;
	if (s.state === "waiting" && !blinkOn) bg = COLORS.waitingDim;
	const dark = s.state === "working";
	const fg = dark ? "#1A1A1A" : "#FFFFFF";
	const sub = dark ? "rgba(0,0,0,0.65)" : "rgba(255,255,255,0.7)";
	const large = o.size === "large";

	const meta = o.meta ? [shortModel(s.model), s.effort, shortMode(s.mode)].filter(Boolean).join(" · ") : "";
	const bar = o.context ? contextBar(s, dark, meta ? 80 : 74) : "";

	// Title: centred in whatever room the optional lines leave.
	const size = large ? 24 : 20;
	const lineH = large ? 27 : 23;
	const lines = wrap(s.title, large ? 10 : 12, 2);
	const centre = meta || bar ? (meta && bar ? 31 : 36) : 48;
	const first = centre - ((lines.length - 1) * lineH) / 2 + size * 0.35;
	const parts = lines.map((l, i) => text(72, first + i * lineH, l, size, fg, 600));
	// Shrink the meta line until it fits the key (~0.47 em per character in Segoe UI).
	if (meta) parts.push(text(72, bar ? 72 : 82, meta, Math.min(large ? 15 : 13, Math.floor(136 / (meta.length * 0.47))), sub, 500));
	parts.push(bar);

	parts.push(`<rect x="0" y="96" width="144" height="48" fill="#000" fill-opacity="0.25"/>`);
	const label = STATES.has(s.state) ? t(s.state) : "";
	const withTime = o.waitTime && s.state === "waiting" && s.waitingSince ? `${label} · ${elapsed(s.waitingSince)}` : label;
	let detail = "";
	if (o.detail && s.detail && s.state !== "idle") detail = text(72, 137, clip(s.detail, large ? 13 : 15), large ? 16 : 14, fg, 400);
	else if (o.detail && s.state === "idle" && s.updatedAt) detail = text(72, 137, `${t("idleSince")} ${elapsed(s.updatedAt)}`, large ? 15 : 13, sub, 400);
	// Without a detail line the label moves to the middle of the band.
	parts.push(text(72, detail ? 118 : 127, withTime, large ? 20 : 17, fg, 700));
	parts.push(detail);
	return svg(bg, parts);
}

function contextBar(s, dark, y = 80) {
	if (!s.contextTokens || !s.contextMax) return "";
	const pct = Math.min(1, s.contextTokens / s.contextMax);
	const x = 10, w = 92, h = 8;
	const color = pct >= 0.8 ? "#FF4D4D" : pct >= 0.5 ? "#FFC23D" : "#7CE0A3";
	const track = dark ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.2)";
	const fill = dark && pct < 0.8 ? "#1A1A1A" : color;
	return (
		`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${track}"/>` +
		`<rect x="${x}" y="${y}" width="${Math.max(4, Math.round(w * pct))}" height="${h}" rx="4" fill="${fill}"/>` +
		text(136, y + 8, `${Math.round(pct * 100)}%`, 13, dark ? "#1A1A1A" : "#FFFFFF", 700, "end")
	);
}

/**
 * @param {{ waiting: number, working: number, done: number, oldestWaitingSince?: number, idleHint?: string }} c
 */
export function overviewImage(c, { blinkOn }) {
	if (c.waiting > 0) {
		const bg = blinkOn ? COLORS.waiting : COLORS.waitingDim;
		return svg(bg, [
			text(72, 78, String(c.waiting), 64, "#FFF", 800),
			text(72, 108, t(c.waiting === 1 ? "oneWaiting" : "manyWaiting"), 18, "#FFF", 600),
			c.oldestWaitingSince ? text(72, 132, elapsed(c.oldestWaitingSince), 16, "#FFF", 400) : "",
		]);
	}
	const bg = c.done > 0 ? COLORS.done : c.working > 0 ? "#3A2D10" : COLORS.idle;
	return svg(bg, [
		text(72, 34, "Claude", 22, "#FFF", 700),
		text(72, 70, `● ${c.working} ${t("active")}`, 18, COLORS.working, 600),
		text(72, 96, `● ${c.done} ${t("finished")}`, 18, c.done > 0 ? "#FFF" : "#7BC79A", 600),
		text(72, 130, c.idleHint ?? "", 14, "#AAA", 400),
	]);
}

/** Key for the bundled profile: back to the previous Stream Deck profile. */
export function backImage() {
	return svg(COLORS.idle, [
		`<path d="M84 44 L56 72 L84 100" fill="none" stroke="#FFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
		text(72, 132, t("back"), 16, "#AAA", 500),
	]);
}

function shortModel(m = "") {
	const r = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d+))?/.exec(m);
	if (!r) return m ? m.replace(/^claude-/, "") : "";
	const name = r[1][0].toUpperCase() + r[1].slice(1);
	return `${name} ${r[2]}${r[3] && r[3].length <= 2 ? "." + r[3] : ""}`;
}

function shortMode(mode) {
	return (
		{ default: t("manual"), acceptEdits: "edits", plan: "plan", auto: "auto", dontAsk: "dontAsk", bypassPermissions: "bypass" }[mode] ??
		mode
	);
}

function svg(bg, parts) {
	const body = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="${bg}"/>${parts.join("")}</svg>`;
	return `data:image/svg+xml;charset=utf8,${encodeURIComponent(body)}`;
}

function text(x, y, str, size, fill, weight = 400, anchor = "middle") {
	return `<text x="${x}" y="${y}" font-family="Segoe UI, Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(str)}</text>`;
}

function esc(s) {
	return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function clip(s, n) {
	return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function wrap(title, width, maxLines) {
	const words = String(title).split(/\s+/).filter(Boolean);
	const lines = [];
	let cur = "";
	for (const w of words) {
		if (!cur) cur = w;
		else if ((cur + " " + w).length <= width) cur += " " + w;
		else {
			lines.push(cur);
			cur = w;
		}
	}
	if (cur) lines.push(cur);
	const out = lines.slice(0, maxLines).map((l) => clip(l, width + 1));
	if (lines.length > maxLines) out[maxLines - 1] = clip(out[maxLines - 1] + "…", width + 1);
	return out.length ? out : ["Session"];
}

export function elapsed(since) {
	const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	if (m < 60) return `${m}m`;
	return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}
