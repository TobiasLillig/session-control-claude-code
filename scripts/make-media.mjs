// Generates the Marketplace listing images (Maker Console > Media) into media/:
//   icon.png       288 x 288   app icon
//   thumbnail.png  1920 x 960  thumbnail
//   gallery-1..3   1920 x 960  gallery images
// Keys are drawn with the plugin's own renderer (src/render.js), so they look exactly like on the deck.
//   node scripts/make-media.mjs
import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { setLanguage } from "../src/i18n.js";
import { sessionImage, overviewImage } from "../src/render.js";

setLanguage("en");
const OUT = path.resolve("media");
fs.mkdirSync(OUT, { recursive: true });

const now = Date.now();
const min = 60_000;
const M = 1_000_000;
const S = (title, state, detail, model, effort, mode, ctx, extra = {}) => ({
	title, state, detail, model, effort, mode, contextTokens: ctx, contextMax: M, updatedAt: now - 2 * min, ...extra,
});
const SESSIONS = [
	S("Fix login redirect", "waiting", "Approval", "claude-opus-5-5", "high", "default", 312_000, { waitingSince: now - 95_000 }),
	S("Refactor payment API", "working", "Bash: npm test", "claude-sonnet-5-5", "medium", "auto", 140_000),
	S("Write release notes", "done", "Your turn", "claude-haiku-5-5", "low", "acceptEdits", 38_000),
	S("Dashboard charts", "working", "Edit: Chart.tsx", "claude-opus-5-5", "high", "auto", 620_000),
	S("Update docs", "idle", "", "claude-sonnet-5-5", "medium", "default", 90_000, { updatedAt: now - 12 * min }),
	S("Plan database migration", "waiting", "Review plan", "claude-opus-5-5", "xhigh", "plan", 205_000, { waitingSince: now - 40_000 }),
	S("Investigate flaky test", "done", "Your turn", "claude-opus-5-5", "medium", "auto", 860_000),
	S("Add dark mode", "working", "thinking …", "claude-sonnet-5-5", "high", "acceptEdits", 55_000),
	S("Onboarding emails", "idle", "", "claude-haiku-5-5", "low", "default", 22_000, { updatedAt: now - 47 * min }),
	S("Cache invalidation bug", "working", "Read: cache.ts", "claude-opus-5-5", "medium", "auto", 410_000),
	S("Translate settings page", "done", "Your turn", "claude-sonnet-5-5", "low", "acceptEdits", 120_000),
	S("Security headers", "idle", "", "claude-opus-5-5", "medium", "default", 175_000, { updatedAt: now - 2 * 60 * min }),
	S("Release checklist", "working", "Bash: git status", "claude-sonnet-5-5", "medium", "auto", 66_000),
	S("API rate limits", "done", "Your turn", "claude-opus-5-5", "high", "auto", 290_000),
];

function counts(list) {
	const waiting = list.filter((s) => s.state === "waiting");
	return {
		waiting: waiting.length,
		working: list.filter((s) => s.state === "working").length,
		done: list.filter((s) => s.state === "done").length,
		oldestWaitingSince: Math.min(...waiting.map((s) => s.waitingSince)),
		idleHint: "▶ Claude profile",
	};
}

// ------------------------------------------------------------------ helpers

const FONT = "Segoe UI, Arial, sans-serif";
const BG = "#0E1013";

/** Decodes a key data URI and places it at x,y with the given size and rounded corners. */
let clipId = 0;
function key(dataUri, x, y, size, r = size * 0.12) {
	const inner = decodeURIComponent(dataUri.replace(/^data:image\/svg\+xml;charset=utf8,/, ""));
	const body = inner.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
	const id = `k${clipId++}`;
	return (
		`<clipPath id="${id}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${r}"/></clipPath>` +
		`<g clip-path="url(#${id})"><svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 144 144">${body}</svg></g>` +
		`<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${r}" fill="none" stroke="#FFFFFF" stroke-opacity="0.08"/>`
	);
}

function text(x, y, str, size, fill, weight = 400, anchor = "start", extra = "") {
	const esc = String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${esc}</text>`;
}

/** A 5 x 3 key device (stylised), keys given row by row. */
function deck(x, y, keySize, keys) {
	const gap = Math.round(keySize * 0.16);
	const pad = Math.round(keySize * 0.32);
	const w = 5 * keySize + 4 * gap + 2 * pad;
	const h = 3 * keySize + 2 * gap + 2 * pad;
	let out =
		`<rect x="${x + 6}" y="${y + 18}" width="${w}" height="${h}" rx="${pad}" fill="#000" fill-opacity="0.45"/>` +
		`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${pad}" fill="url(#body)"/>` +
		`<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${pad - 1}" fill="none" stroke="#FFFFFF" stroke-opacity="0.07" stroke-width="2"/>`;
	keys.forEach((img, i) => {
		const col = i % 5, row = Math.floor(i / 5);
		out += key(img, x + pad + col * (keySize + gap), y + pad + row * (keySize + gap), keySize);
	});
	return { svg: out, w, h };
}

const DEFS = `<defs>
	<linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26292F"/><stop offset="1" stop-color="#17191D"/></linearGradient>
	<radialGradient id="glow" cx="0.72" cy="0.5" r="0.6"><stop offset="0" stop-color="#E09F1F" stop-opacity="0.16"/><stop offset="1" stop-color="#E09F1F" stop-opacity="0"/></radialGradient>
	<radialGradient id="glowRed" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#D7263D" stop-opacity="0.35"/><stop offset="1" stop-color="#D7263D" stop-opacity="0"/></radialGradient>
</defs>`;

function page(w, h, content) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${DEFS}<rect width="${w}" height="${h}" fill="${BG}"/>${content}</svg>`;
}

function save(name, svg, width) {
	const png = new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: true, defaultFontFamily: "Segoe UI" } })
		.render()
		.asPng();
	fs.writeFileSync(path.join(OUT, name), png);
	console.log(`wrote media/${name} (${Math.round(png.length / 1024)} KB)`);
}

const deckKeys = (list) => {
	const keys = list.slice(0, 14).map((s, i) => sessionImage(s, { blinkOn: true, slot: i }));
	keys.push(overviewImage(counts(list), { blinkOn: true }));
	return keys;
};

// ------------------------------------------------------------------ icon 288 x 288

{
	const c = { waiting: "#D7263D", working: "#E09F1F", done: "#2E9E5B", idle: "#3A3F48" };
	const k = 96, g = 18, x0 = (288 - 2 * k - g) / 2;
	const tile = (x, y, fill, extra = "") => `<rect x="${x}" y="${y}" width="${k}" height="${k}" rx="20" fill="${fill}"/>${extra}`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="288" height="288" viewBox="0 0 288 288">
		<rect width="288" height="288" rx="56" fill="#16181C"/>
		${tile(x0, x0, c.waiting, `<text x="${x0 + k / 2}" y="${x0 + k / 2 + 22}" font-family="${FONT}" font-size="64" font-weight="800" fill="#FFF" text-anchor="middle">!</text>`)}
		${tile(x0 + k + g, x0, c.working, `<circle cx="${x0 + k + g + k / 2 - 22}" cy="${x0 + k / 2}" r="8" fill="#1A1A1A"/><circle cx="${x0 + k + g + k / 2}" cy="${x0 + k / 2}" r="8" fill="#1A1A1A"/><circle cx="${x0 + k + g + k / 2 + 22}" cy="${x0 + k / 2}" r="8" fill="#1A1A1A"/>`)}
		${tile(x0, x0 + k + g, c.done, `<path d="M${x0 + 26} ${x0 + k + g + 50} l16 16 l30 -32" fill="none" stroke="#FFF" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`)}
		${tile(x0 + k + g, x0 + k + g, c.idle, `<path d="M${x0 + k + g + 36} ${x0 + k + g + 28} l28 20 l-28 20 z" fill="#FFF"/>`)}
	</svg>`;
	save("icon.png", svg, 288);
}

// ------------------------------------------------------------------ thumbnail 1920 x 960

{
	const d = deck(0, 0, 150, deckKeys(SESSIONS));
	const dx = 1920 - d.w - 100, dy = (960 - d.h) / 2;
	const content =
		`<rect width="1920" height="960" fill="url(#glow)"/>` +
		text(120, 360, "Session Control", 86, "#FFFFFF", 800) +
		text(124, 435, "for Claude Code", 56, "#E09F1F", 600) +
		text(124, 540, "Every session on its own key.", 38, "#B8BEC8", 400) +
		text(124, 595, "One press jumps into the chat.", 38, "#B8BEC8", 400) +
		text(124, 700, "STREAM DECK PLUGIN", 26, "#6E7581", 700, "start", `letter-spacing="4"`) +
		`<g transform="translate(${dx} ${dy})">${d.svg}</g>`;
	save("thumbnail.png", page(1920, 960, content), 1920);
}

// ------------------------------------------------------------------ gallery 1: overview + legend

{
	const d = deck(0, 0, 160, deckKeys(SESSIONS));
	const dx = 110, dy = 250;
	const legend = [
		["#D7263D", "Waiting", "needs your approval or answer"],
		["#E09F1F", "Working", "Claude is busy"],
		["#2E9E5B", "Done", "your turn"],
		["#2B2F36", "Ready", "idle, nothing to do"],
	];
	let lg = "";
	legend.forEach(([c, a, b], i) => {
		const y = 300 + i * 92;
		lg += `<rect x="${dx + d.w + 90}" y="${y - 34}" width="44" height="44" rx="8" fill="${c}" stroke="#FFFFFF" stroke-opacity="0.15"/>`;
		lg += text(dx + d.w + 156, y - 2, a, 38, "#FFFFFF", 700);
		lg += text(dx + d.w + 156, y + 30, b, 26, "#9AA1AC", 400);
	});
	const content =
		text(110, 130, "Every session at a glance", 72, "#FFFFFF", 800) +
		text(112, 190, "Status, model, effort, mode and context — live on every key.", 34, "#B8BEC8", 400) +
		`<g transform="translate(${dx} ${dy})">${d.svg}</g>` +
		lg;
	save("gallery-1.png", page(1920, 960, content), 1920);
}

// ------------------------------------------------------------------ gallery 2: waiting

{
	const big = 400;
	const waiting = SESSIONS[0];
	const k1 = sessionImage(waiting, { blinkOn: true, slot: 0 });
	const k2 = overviewImage(counts(SESSIONS), { blinkOn: true });
	const y = 380;
	const content =
		`<ellipse cx="1260" cy="${y + big / 2}" rx="760" ry="380" fill="url(#glowRed)"/>` +
		text(110, 200, "Never miss an approval", 72, "#FFFFFF", 800) +
		text(112, 265, "Waiting sessions blink red, with the time they have been waiting.", 34, "#B8BEC8", 400) +
		text(112, 312, "One press opens exactly that chat in the Claude desktop app.", 34, "#B8BEC8", 400) +
		key(k1, 900, y, big) +
		key(k2, 900 + big + 110, y, big) +
		text(900 + big / 2, y + big + 60, "Session key", 30, "#9AA1AC", 600, "middle") +
		text(900 + big + 110 + big / 2, y + big + 60, "Waiting key", 30, "#9AA1AC", 600, "middle") +
		text(112, 560, "• Approvals, questions and plans", 34, "#FFFFFF", 500) +
		text(112, 620, "• Jumps to the longest-waiting session", 34, "#FFFFFF", 500) +
		text(112, 680, "• Nothing waiting? Open the Claude", 34, "#FFFFFF", 500) +
		text(140, 728, "profile or your last session", 34, "#FFFFFF", 500);
	save("gallery-2.png", page(1920, 960, content), 1920);
}

// ------------------------------------------------------------------ gallery 3: anatomy of a key

{
	const big = 560;
	const s = SESSIONS[3];
	const kx = 1060, ky = 260;
	const sc = big / 144;
	const k = sessionImage(s, { blinkOn: true, slot: 0 });
	// Points on the key (in key units) and where their labels sit (page y), so labels never overlap.
	const label = (yKey, ly, title, sub) => {
		const yy = ky + yKey * sc;
		return (
			`<polyline points="${kx - 18},${yy} ${kx - 110},${yy} ${kx - 170},${ly}" fill="none" stroke="#FFFFFF" stroke-opacity="0.85" stroke-width="3"/>` +
			`<circle cx="${kx - 18}" cy="${yy}" r="8" fill="#FFFFFF"/>` +
			text(kx - 195, ly + 4, title, 38, "#FFFFFF", 700, "end") +
			text(kx - 195, ly + 44, sub, 26, "#9AA1AC", 400, "end")
		);
	};
	const content =
		text(110, 130, "All the details on one key", 72, "#FFFFFF", 800) +
		text(112, 190, "Know what each session is doing without switching windows.", 34, "#B8BEC8", 400) +
		key(k, kx, ky, big) +
		label(30, 330, "Session title", "or the name you gave it") +
		label(68, 470, "Model · effort · mode", "e.g. Opus 5.5 · high · auto") +
		label(84, 610, "Context window", "fill level of the session's context") +
		label(122, 750, "Status and current step", "tool, question or idle time");
	save("gallery-3.png", page(1920, 960, content), 1920);
}
