importScripts("host-name.js");

function permitted(raw, policy) {
  try {
    const url = new URL(raw);
    return ["https:", "http:"].includes(url.protocol) && policy.schemes.includes(url.protocol) &&
      !url.username && !url.password && !policy.blockedHosts.includes(url.hostname.toLowerCase());
  } catch { return false; }
}

async function handle({ tool, args, policy }) {
  if (tool === "browser_list_tabs") {
    const query = (args.query ?? "").toLowerCase();
    const tabs = (await chrome.tabs.query({ windowType: "normal" })).filter(t =>
      !t.incognito && permitted(t.url, policy) && (t.title + " " + t.url).toLowerCase().includes(query));
    return { tabs: tabs.slice(0, 60).map(t => ({ tabId: t.id, title: t.title.slice(0, 240), url: t.url.slice(0, 1600), active: t.active })),
      total: tabs.length };
  }
  if (tool === "browser_open_url") {
    if (!permitted(args.url, policy)) throw Error("Opening this URL is blocked by policy.");
    const tab = await chrome.tabs.create({ url: args.url });
    return { tabId: tab.id, requestedUrl: args.url };
  }
  if (tool === "browser_search") {
    const url = new URL("https://www.google.com/search");
    url.searchParams.set("q", args.query);
    if (!permitted(url.href, policy)) throw Error("Search destination blocked by URL policy.");
    const tab = await chrome.tabs.create({ url: url.href });
    return { tabId: tab.id, url: url.href };
  }
  let tab = args.tabId === undefined ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
    : await chrome.tabs.get(args.tabId);
  if (tool === "browser_read_page" && tab) {
    const deadline = Date.now() + 5000;
    while ((tab.status === "loading" || tab.pendingUrl) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 150));
      tab = await chrome.tabs.get(tab.id);
    }
  }
  if (!tab || tab.incognito || !permitted(tab.url, policy)) throw Error("Select a permitted HTTP or HTTPS tab.");
  if (tool === "browser_switch_tab") {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { tabId: tab.id, url: tab.url };
  }
  if (tool === "browser_navigate") {
    if (!permitted(args.url, policy)) throw Error("Navigation destination blocked by URL policy.");
    await chrome.tabs.update(tab.id, { url: args.url, active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { tabId: tab.id, requestedUrl: args.url };
  }
  if (tool !== "browser_read_page") throw Error("Unknown browser action.");
  if (tab.status === "loading" || tab.pendingUrl) throw Error("Page is loading. Read this tab again after navigation.");
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, args: [tab.url, args.offset ?? 0],
    func: (expected, offset) => {
      if (location.href !== expected) throw Error("Page changed. Request a fresh read.");
      const text = document.body?.innerText ?? "";
      return { url: location.href, title: document.title.slice(0, 240), text: text.slice(offset, offset + 12000),
        nextOffset: offset + 12000 < text.length ? offset + 12000 : null,
        links: Array.from(document.links).filter(a => /^https?:$/.test(a.protocol) && a.innerText.trim())
          .slice(0, 40).map(a => ({ text: a.innerText.trim().slice(0, 140), url: a.href.slice(0, 2048) })) };
    }
  });
  return { tabId: tab.id, ...result };
}

let connection;
function connect() {
  if (connection) return;
  const port = chrome.runtime.connectNative(HOST_NAME);
  connection = port;
  port.onMessage.addListener(async message => {
    let result;
    try { result = { ok: true, untrusted: true, ...await handle(message) }; }
    catch (error) { result = { ok: false, message: String(error.message || error) }; }
    if (connection === port) port.postMessage({ id: message.id, result });
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    connection = undefined;
    chrome.alarms.create("reconnect", { delayInMinutes: 1 });
  });
}
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
