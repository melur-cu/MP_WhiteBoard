// MP_WhiteBoard service worker: keyboard shortcuts and right-click menu.
const BOARD_URL = chrome.runtime.getURL('board.html');

async function openBoard() {
  await chrome.tabs.create({ url: BOARD_URL });
}

async function toggleOverlay(tab) {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['overlay.js'] });
  } catch (err) {
    // chrome://, the Web Store and some other pages can't be scripted.
    console.warn('MP_WhiteBoard: cannot draw on this page:', err && err.message);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'cb-annotate', title: 'Draw on this page', contexts: ['page', 'selection', 'image', 'link'] });
    chrome.contextMenus.create({ id: 'cb-board', title: 'Open MP_WhiteBoard', contexts: ['page', 'selection', 'image', 'link'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'cb-annotate') toggleOverlay(tab);
  if (info.menuItemId === 'cb-board') openBoard();
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-board') openBoard();
  if (command === 'toggle-overlay') toggleOverlay(tab);
});
