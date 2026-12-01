import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash, generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";

if (process.platform !== "win32") throw Error("This installer targets Pengu on Windows.");
const profile = process.argv[2] ?? "Default";
if (!/^(Default|Profile [1-9][0-9]*)$/.test(profile)) throw Error("Use a Chrome profile directory name, e.g. Default or Profile 1.");
const dir = path.join(process.env.LOCALAPPDATA, "Pengu", "Chrome", profile);
const extension = path.join(dir, "extension");
mkdirSync(extension, { recursive: true });
const manifestPath = path.join(extension, "manifest.json");
const key = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")).key :
  generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "der" }).toString("base64");
const id = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32)
  .replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const name = "com.pengu.chrome." + id;
function save(file, data) { writeFileSync(file, JSON.stringify(data, null, 2)); }
save(manifestPath, { manifest_version: 3, name: "Pengu browser (" + profile + ")", version: "1.0.0",
  description: "Connect this Chrome profile to the local Pengu agent.",
  key, permissions: ["tabs", "scripting", "nativeMessaging", "alarms"],
  host_permissions: ["http://*/*", "https://*/*"], incognito: "not_allowed",
  background: { service_worker: "worker.js" } });
writeFileSync(path.join(extension, "host-name.js"), "const HOST_NAME = " + JSON.stringify(name) + ";");
copyFileSync(new URL("worker.js", import.meta.url), path.join(extension, "worker.js"));
copyFileSync(new URL("host.mjs", import.meta.url), path.join(dir, "host.mjs"));
const launcher = path.join(dir, "host.cmd");
writeFileSync(launcher, '@echo off\r\n"' + process.execPath.replaceAll("%", "%%") + '" "%~dp0host.mjs"\r\n');
const manifest = path.join(dir, "host.json");
save(manifest, { name, description: "Pengu Chrome session", path: launcher, type: "stdio",
  allowed_origins: ["chrome-extension://" + id + "/"] });
execFileSync("reg.exe", ["add", "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + name,
  "/ve", "/t", "REG_SZ", "/d", manifest, "/f"], { windowsHide: true });
console.log("In Chrome profile " + profile + ", open chrome://extensions, enable Developer mode, and Load unpacked:\n" + extension);
