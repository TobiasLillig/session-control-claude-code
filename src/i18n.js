// Key texts in German and English. The language follows the Stream Deck app
// (German when the app runs in German, English otherwise).

const STRINGS = {
	en: {
		// status labels (status band)
		waiting: "WAITING",
		working: "WORKING",
		done: "DONE",
		idle: "READY",
		error: "ERROR",
		// detail line
		thinking: "thinking …",
		reviewPlan: "Review plan",
		question: "Question",
		approval: "Approval",
		input: "Input",
		busy: "working",
		yourTurn: "Your turn",
		failed: "Error",
		idleSince: "idle for",
		manual: "manual",
		// overview key
		oneWaiting: "waiting",
		manyWaiting: "waiting",
		active: "active",
		finished: "done",
		toProfile: "▶ Claude profile",
		toPage: "▶ Claude · p.",
		toLast: "▶ last session",
		back: "back",
		setup: "⚙ set up",
		setupLine1: "Set up",
		setupLine2: "in key settings",
	},
	de: {
		waiting: "WARTET",
		working: "ARBEITET",
		done: "FERTIG",
		idle: "BEREIT",
		error: "FEHLER",
		thinking: "denkt …",
		reviewPlan: "Plan prüfen",
		question: "Frage",
		approval: "Freigabe",
		input: "Eingabe",
		busy: "arbeitet",
		yourTurn: "Dein Zug",
		failed: "Fehler",
		idleSince: "still seit",
		manual: "manuell",
		oneWaiting: "wartet",
		manyWaiting: "warten",
		active: "aktiv",
		finished: "fertig",
		toProfile: "▶ Claude-Profil",
		toPage: "▶ Claude · S.",
		toLast: "▶ letzte Session",
		back: "zurück",
		setup: "⚙ einrichten",
		setupLine1: "Einrichten",
		setupLine2: "in den Einstellungen",
	},
};

let lang = "en";

/** Sets the language from Stream Deck's application language code (e.g. "de", "en", "fr"). */
export function setLanguage(code) {
	lang = String(code ?? "").toLowerCase().startsWith("de") ? "de" : "en";
}

export function t(key) {
	return STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
}
