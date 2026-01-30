// Background service worker for YouTube Real-time Translator

// Handle installation
chrome.runtime.onInstalled.addListener(() => {
  console.log('YouTube Real-time Translator installed');
  
  // Set default settings
  chrome.storage.local.set({
    voice: 'en-US-AriaNeural',
    originalVolume: 0.2
  });
});

// Handle messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Relay messages between popup and content scripts if needed
  return true;
});
