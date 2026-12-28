// Runs on the karaoke app's own host and big-screen pages.
document.documentElement.dataset.extension = 'on';

if (location.pathname === '/stage') {
  const loop = async () => {
    let reply;
    try { reply = await chrome.runtime.sendMessage({ type: 'tick', report: {} }); }
    catch { return; } // the extension was reloaded; refreshing the page reconnects it
    document.documentElement.dataset.elsewhere = reply?.elsewhere ? 'yes' : '';
    setTimeout(loop, 700);
  };
  loop();
} else {
  document.addEventListener('karaoke-open-stage', () => chrome.runtime.sendMessage({ type: 'open-stage' }));
}
