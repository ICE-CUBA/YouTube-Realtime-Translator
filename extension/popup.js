// Popup script for YouTube Real-time Translator

const BACKEND_URL = 'http://localhost:8765';
const WS_URL = 'ws://localhost:8765/ws';

let isTranslating = false;

// DOM elements
const serverStatus = document.getElementById('serverStatus');
const translationStatus = document.getElementById('translationStatus');
const detectedLang = document.getElementById('detectedLang');
const toggleBtn = document.getElementById('toggleBtn');
const settingsBtn = document.getElementById('settingsBtn');
const settingsPanel = document.getElementById('settingsPanel');
const transcriptText = document.getElementById('transcriptText');
const voiceSelect = document.getElementById('voiceSelect');
const originalVolume = document.getElementById('originalVolume');

// Check backend server status
async function checkServerStatus() {
  try {
    const response = await fetch(`${BACKEND_URL}/health`, { 
      method: 'GET',
      mode: 'cors'
    });
    if (response.ok) {
      serverStatus.textContent = 'Connected';
      serverStatus.className = 'status-value connected';
      toggleBtn.disabled = false;
      return true;
    }
  } catch (e) {
    console.error('Server check failed:', e);
  }
  serverStatus.textContent = 'Disconnected';
  serverStatus.className = 'status-value disconnected';
  toggleBtn.disabled = true;
  return false;
}

// Load saved settings
async function loadSettings() {
  const settings = await chrome.storage.local.get(['voice', 'originalVolume']);
  if (settings.voice) {
    voiceSelect.value = settings.voice;
  }
  if (settings.originalVolume !== undefined) {
    originalVolume.value = settings.originalVolume;
  }
}

// Save settings
async function saveSettings() {
  await chrome.storage.local.set({
    voice: voiceSelect.value,
    originalVolume: originalVolume.value
  });
}

// Toggle translation
async function toggleTranslation() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  if (!tab.url.includes('youtube.com/watch')) {
    alert('Please navigate to a YouTube video first!');
    return;
  }

  isTranslating = !isTranslating;
  
  // Send message to content script
  chrome.tabs.sendMessage(tab.id, {
    action: isTranslating ? 'startTranslation' : 'stopTranslation',
    settings: {
      voice: voiceSelect.value,
      originalVolume: parseFloat(originalVolume.value)
    }
  });

  updateUI();
}

// Update UI state
function updateUI() {
  if (isTranslating) {
    toggleBtn.textContent = 'Stop Translation';
    toggleBtn.style.background = '#f44336';
    translationStatus.textContent = 'Active';
    translationStatus.className = 'status-value translating';
  } else {
    toggleBtn.textContent = 'Start Translation';
    toggleBtn.style.background = '#ff0000';
    translationStatus.textContent = 'Idle';
    translationStatus.className = 'status-value';
  }
}

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'transcriptUpdate') {
    transcriptText.textContent = message.text;
  } else if (message.type === 'languageDetected') {
    detectedLang.textContent = message.language;
  } else if (message.type === 'translationStopped') {
    isTranslating = false;
    updateUI();
  }
});

// Settings toggle
settingsBtn.addEventListener('click', () => {
  settingsPanel.style.display = settingsPanel.style.display === 'none' ? 'block' : 'none';
});

// Save settings on change
voiceSelect.addEventListener('change', saveSettings);
originalVolume.addEventListener('change', saveSettings);

// Toggle button
toggleBtn.addEventListener('click', toggleTranslation);

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await checkServerStatus();
  
  // Check status periodically
  setInterval(checkServerStatus, 5000);
  
  // Check if translation is already running
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url.includes('youtube.com')) {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'getStatus' });
      if (response && response.isTranslating) {
        isTranslating = true;
        updateUI();
      }
    } catch (e) {
      // Content script might not be loaded yet
    }
  }
});
