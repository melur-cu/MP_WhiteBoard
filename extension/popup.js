document.getElementById('open').addEventListener('click', async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('board.html') });
  window.close();
});

document.getElementById('annotate').addEventListener('click', async () => {
  const msg = document.getElementById('msg');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['overlay.js'] });
    window.close();
  } catch {
    msg.textContent = "Chrome doesn't allow drawing on this page (chrome:// pages, the Web Store, PDF viewer). Open a normal website, or use the whiteboard instead.";
    msg.style.display = 'block';
  }
});
