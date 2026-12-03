const HOST = "br.dev.moah.meet";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender.id || sender.id !== chrome.runtime.id) {
    return;
  }
  if (!message || message.origem !== "meet-participacao" || message.versao !== 1) {
    return;
  }
  chrome.runtime.sendNativeMessage(HOST, message, (response) => {
    sendResponse(response ?? { aceito: false, motivo: chrome.runtime.lastError?.message || "sem_resposta" });
  });
  return true;
});
