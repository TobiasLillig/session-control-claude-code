// Restarts the plugin by ending its Node process; Stream Deck relaunches it right away.
// (`streamdeck restart` only works with Stream Deck developer mode enabled.)
import { execFileSync } from "node:child_process";

const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'io\\.sessioncontrol\\.claudecode\\.sdPlugin' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`;
const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { encoding: "utf8" }).trim();
console.log(out ? `Stopped plugin process ${out.split(/\s+/).join(", ")}; Stream Deck restarts it.` : "Plugin was not running.");
