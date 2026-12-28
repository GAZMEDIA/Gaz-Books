// Automatic updates from the Gaz website (gazgoc.com.ng/downloads/gazbook.yml).
// The app checks when it opens and every 4 hours, downloads a new version quietly,
// then asks to restart. If the person says "Later", it installs when GazBook closes.
const { app, dialog } = require('electron');

const FEED = 'https://gazgoc.com.ng/downloads/';

function startUpdates(getWin) {
  if (!app.isPackaged || process.env.GAZBOOK_NO_UPDATE) return null;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return null; }
  autoUpdater.setFeedURL({ provider: 'generic', url: FEED, channel: 'gazbook' });
  autoUpdater.allowDowngrade = false; // setting a channel turns this on; never go back a version
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  let asked = false;
  autoUpdater.on('error', (e) => console.log('update check failed:', e && e.message));
  autoUpdater.on('update-downloaded', async (info) => {
    if (asked) return; asked = true;
    const win = getWin();
    const r = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
      title: 'GazBook update',
      message: `A new version of GazBook (${info.version}) is ready.`,
      detail: 'Restart now to use it. If you choose Later, it will be installed when you close GazBook.'
    });
    if (r.response === 0) setImmediate(() => autoUpdater.quitAndInstall(false, true));
  });
  const check = () => autoUpdater.checkForUpdates().catch((e) => console.log('update check failed:', e && e.message));
  setTimeout(check, 10 * 1000);
  setInterval(check, 4 * 60 * 60 * 1000);
  return autoUpdater;
}

module.exports = { startUpdates, FEED };
