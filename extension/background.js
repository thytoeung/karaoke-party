// Moves the big-screen tab between the karaoke lobby page and YouTube.
// Only that one tab is ever touched; other YouTube tabs behave as usual.
const BASE = 'http://localhost:5050';
const LOBBY = `${BASE}/stage`;

const getStage = async () => (await chrome.storage.session.get('stage')).stage;
const setStage = (stage) => chrome.storage.session.set({ stage });
const tabExists = (id) => chrome.tabs.get(id).then(() => true, () => false);

async function openStage(sender) {
  const stage = await getStage();
  if (stage && await tabExists(stage.tabId)) {
    const tab = await chrome.tabs.get(stage.tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
    return;
  }
  const here = await chrome.windows.get(sender.tab.windowId);
  const x = here.left + here.width / 2, y = here.top + here.height / 2;
  const displays = await chrome.system.display.getInfo();
  const other = displays.find(({ bounds: b }) => !(x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height));
  const area = (other ?? displays[0]).workArea;
  const win = await chrome.windows.create({
    url: LOBBY, type: 'popup',
    left: area.left + 40, top: area.top + 40, width: Math.min(1280, area.width - 80), height: Math.min(760, area.height - 80),
  });
  if (other) await chrome.windows.update(win.id, { state: 'fullscreen' });
}

async function tick(report, sender) {
  const tabId = sender.tab.id;
  const url = new URL(sender.url);
  const inLobby = url.origin === BASE;
  let stage = await getStage();
  if (stage?.tabId !== tabId) {
    if (!inLobby) return { stage: false };
    if (stage && await tabExists(stage.tabId)) return { stage: false, elsewhere: true };
    stage = { tabId };
    await setStage(stage);
  }

  const res = await fetch(`${BASE}/api/host/stage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report), signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return { stage: true, offline: true };
  const state = await res.json();

  const { play } = state;
  const showing = inLobby ? null : report.pageVideo;
  let target = null;
  if (play && showing !== play.videoId) target = `https://www.youtube.com/watch?v=${play.videoId}${play.startAt ? `&t=${play.startAt}s` : ''}`;
  if (!play && !inLobby) target = LOBBY;
  if (target) {
    // The old page keeps reporting until the new one loads, so do not navigate twice.
    if (stage.target !== target || Date.now() - stage.at > 8000) {
      await setStage({ tabId, target, at: Date.now() });
      await chrome.tabs.update(tabId, { url: target });
    }
  } else if (stage.target) await setStage({ tabId });
  return { stage: true, ...state };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!sender.tab) return;
  const job = message.type === 'open-stage' ? openStage(sender) : message.type === 'tick' ? tick(message.report, sender) : null;
  if (!job) return;
  job.then(reply, (e) => reply({ stage: true, offline: true, error: String(e) }));
  return true;
});
