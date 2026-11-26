// Generates the bundled "Claude" profile (Stream Deck 15 keys, 5x3):
//   row 0-1: 10 session keys
//   row 2:   back (left), overview (right, configured as "inside the Claude profile")
// Output: io.sessioncontrol.claudecode.sdPlugin/profiles/Claude.streamDeckProfile (a zip).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const PLUGIN = "io.sessioncontrol.claudecode";
const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, `${PLUGIN}.sdPlugin`, "profiles");
const OUT = path.join(OUT_DIR, "Claude.streamDeckProfile");
const PROFILE_UUID = "6C1A5D2E-3B4F-4C8A-9E21-C1A0DE5D0001";

const state = { FFamily: "", FSize: "", FStyle: "", FUnderline: "", Image: "", Title: "", TitleAlignment: "", TitleColor: "", TitleShow: "" };
const key = (name, uuid, settings = null) => ({ Name: name, Settings: settings, State: 0, States: [{ ...state }], UUID: uuid });

const actions = {};
for (let row = 0; row < 2; row++)
	for (let col = 0; col < 5; col++) actions[`${col},${row}`] = key("Claude Session", `${PLUGIN}.session`);
actions["0,2"] = key("Claude Zurück", `${PLUGIN}.back`);
actions["4,2"] = key("Claude Wartende", `${PLUGIN}.waiting`, { inProfile: true });

const manifest = {
	Actions: actions,
	DeviceModel: "20GBA9901",
	InstalledByPluginUUID: PLUGIN,
	Name: "Claude",
	PreconfiguredName: "profiles/Claude",
	Version: "1.0",
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claude-profile-"));
const dir = path.join(tmp, `${PROFILE_UUID}.sdProfile`);
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(OUT, { force: true });
// bsdtar (Windows 10+) writes zip archives with -a and a .zip name; rename afterwards.
const zip = path.join(tmp, "profile.zip");
execFileSync("tar", ["-a", "-cf", zip, "-C", tmp, `${PROFILE_UUID}.sdProfile`]);
fs.copyFileSync(zip, OUT);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Wrote ${path.relative(ROOT, OUT)}`);
