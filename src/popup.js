import { $, h, store, theme, idb } from './util.js';
await theme();
const go = (q) => {
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html' + q) });
  close();
};
$('#on').checked = await store.get('enabled', true);
$('#on').onchange = (e) => store.set('enabled', e.target.checked);
$('#open').onclick = () => go('?abrir=1');
$('#tools').onclick = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('tools.html') });
  close();
};
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
$('#web').onclick = async () => {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => setTimeout(() => window.print(), 50),
    });
    close();
  } catch {
    $('#web').textContent = 'Página bloqueada';
  }
};
$('#shot').onclick = async () => {
  try {
    const url = await chrome.tabs.captureVisibleTab();
    await idb.set('inbox', [{ name: 'tela.png', blob: await (await fetch(url)).blob() }]);
    chrome.tabs.create({ url: chrome.runtime.getURL('tools.html#img2pdf') });
    close();
  } catch {
    $('#shot').textContent = 'Tela bloqueada';
  }
};
const docs = (await store.docs()).slice(0, 8);
$('#recent').append(
  ...(docs.length
    ? docs.map((d) =>
        h(
          'button',
          { class: 'rec', onclick: () => go(d.url ? '?file=' + encodeURIComponent(d.url) : '?doc=' + d.id) },
          h('b', {}, d.title || d.name),
          h('small', {}, `Página ${d.page || 1} de ${d.pages}`),
        ),
      )
    : [h('small', {}, 'Nada ainda. Abra um PDF.')]),
);
chrome.extension.isAllowedFileSchemeAccess((ok) => {
  $('#fileHelp').hidden = ok;
});
$('#perm').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id });
