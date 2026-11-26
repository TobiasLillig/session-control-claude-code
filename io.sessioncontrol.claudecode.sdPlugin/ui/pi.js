// Shared code for the key settings (property inspectors):
// connection to Stream Deck, settings, German/English texts and the setup box.
//
// Usage in a page:
//   <div id="setup"></div> ... elements with data-i18n="key"
//   <script src="pi.js"></script>
//   <script> PI.start({ de: {...}, en: {...} }, (settings) => { ... }); PI.save(); </script>

const PI_TEXT = {
	de: {
		setupTitle: "Verbindung zu Claude Code",
		setupOk: "Eingerichtet. Neue Claude-Code-Sessions melden ihren Status an dieses Plugin.",
		setupMissing:
			"Noch nicht eingerichtet. Das Plugin trägt dafür lokale Hooks in deine Claude-Code-Einstellungen (~/.claude/settings.json) ein. Vorher wird eine Sicherung angelegt; andere Einträge bleiben unverändert.",
		setupInstall: "Einrichten",
		setupRemove: "Entfernen",
		setupBusy: "Moment …",
		setupError: "Fehler: ",
		setupRestart: "Bereits laufende Sessions werden nach einem Neustart erfasst.",
		setupConfirmRemove: "Wirklich entfernen? Nochmal klicken",
	},
	en: {
		setupTitle: "Connection to Claude Code",
		setupOk: "Set up. New Claude Code sessions report their status to this plugin.",
		setupMissing:
			"Not set up yet. The plugin adds local hooks to your Claude Code settings (~/.claude/settings.json). A backup is made first; other entries stay untouched.",
		setupInstall: "Set up",
		setupRemove: "Remove",
		setupBusy: "One moment …",
		setupError: "Error: ",
		setupRestart: "Sessions that are already running are picked up after a restart.",
		setupConfirmRemove: "Really remove? Click again",
	},
};

const PI = {
	ws: null,
	uuid: null,
	action: null,
	settings: {},
	lang: "en",
	texts: {},

	t(key) {
		return this.texts[this.lang]?.[key] ?? this.texts.en?.[key] ?? PI_TEXT[this.lang][key] ?? PI_TEXT.en[key] ?? key;
	},

	/** @param texts page texts { de: {...}, en: {...} }  @param onSettings called with settings on load and change */
	start(texts, onSettings) {
		this.texts = texts;
		window.connectElgatoStreamDeckSocket = (port, piUuid, registerEvent, info, actionInfo) => {
			this.uuid = piUuid;
			const lang = (JSON.parse(info)?.application?.language ?? "en").toLowerCase();
			this.lang = lang.startsWith("de") ? "de" : "en";
			document.documentElement.lang = this.lang;
			for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = this.t(el.dataset.i18n);
			const ai = JSON.parse(actionInfo);
			this.action = ai.action;
			this.settings = ai.payload.settings || {};
			onSettings(this.settings);
			this.renderSetup(null);

			this.ws = new WebSocket("ws://127.0.0.1:" + port);
			this.ws.onopen = () => {
				this.ws.send(JSON.stringify({ event: registerEvent, uuid: piUuid }));
				this.toPlugin({ cmd: "hooks-status" });
			};
			this.ws.onmessage = (m) => {
				const msg = JSON.parse(m.data);
				if (msg.event === "didReceiveSettings") {
					this.settings = msg.payload.settings || {};
					onSettings(this.settings);
				} else if (msg.event === "sendToPropertyInspector" && msg.payload?.cmd === "hooks") {
					this.renderSetup(msg.payload);
				}
			};
		};
	},

	save() {
		this.ws?.send(JSON.stringify({ event: "setSettings", context: this.uuid, payload: this.settings }));
	},

	toPlugin(payload) {
		this.ws?.send(JSON.stringify({ event: "sendToPlugin", action: this.action, context: this.uuid, payload }));
	},

	/** @param state null while loading, else { installed, error? } */
	renderSetup(state) {
		const box = document.getElementById("setup");
		if (!box) return;
		box.className = "setup" + (state && !state.installed ? " missing" : "");
		box.replaceChildren();
		const h = document.createElement("div");
		h.className = "setup-title";
		h.textContent = this.t("setupTitle");
		box.append(h);
		const p = document.createElement("div");
		p.className = "setup-text";
		if (!state) p.textContent = this.t("setupBusy");
		else if (state.error) p.textContent = this.t("setupError") + state.error;
		else p.textContent = this.t(state.installed ? "setupOk" : "setupMissing");
		box.append(p);
		if (!state) return;
		const btn = document.createElement("button");
		btn.textContent = this.t(state.installed ? "setupRemove" : "setupInstall");
		btn.className = state.installed ? "secondary" : "primary";
		btn.onclick = () => {
			// Removing needs a second click (dialogs like confirm() are unreliable in property inspectors).
			if (state.installed && !btn.dataset.armed) {
				btn.dataset.armed = "1";
				btn.textContent = this.t("setupConfirmRemove");
				return;
			}
			this.renderSetup(null);
			this.toPlugin({ cmd: state.installed ? "hooks-uninstall" : "hooks-install" });
		};
		box.append(btn);
		if (!state.installed) {
			const note = document.createElement("div");
			note.className = "setup-note";
			note.textContent = this.t("setupRestart");
			box.append(note);
		}
	},
};
