// Content script for YouTube Real-time Translator
// Runs on YouTube video pages

const WS_URL = 'ws://localhost:8765/ws';

let isTranslating = false;
let websocket = null;
let audioContext = null;
let mediaStreamSource = null;
let processor = null;
let settings = {
  voice: 'en-US-AriaNeural',
  originalVolume: 0.2
};

// Audio queue for translated speech
let audioQueue = [];
let isPlayingAudio = false;

// Get YouTube video element
function getVideoElement() {
  return document.querySelector('video.html5-main-video');
}

// Initialize audio capture
async function initAudioCapture() {
  const video = getVideoElement();
  if (!video) {
    console.error('YouTube video element not found');
    return false;
  }

  try {
    // Create audio context
    audioContext = new (window.AudioContext || window.webkitAudioContext)({
      sampleRate: 16000 // Whisper expects 16kHz
    });

    // Create media element source from video
    mediaStreamSource = audioContext.createMediaElementSource(video);
    
    // Create gain node to control original audio volume
    const gainNode = audioContext.createGain();
    gainNode.gain.value = settings.originalVolume;
    
    // Connect: video -> gain -> speakers
    mediaStreamSource.connect(gainNode);
    gainNode.connect(audioContext.destination);

    // Create script processor for capturing audio
    processor = audioContext.createScriptProcessor(4096, 1, 1);
    
    // Also connect to processor for capture
    mediaStreamSource.connect(processor);
    processor.connect(audioContext.destination);

    // Process audio chunks
    processor.onaudioprocess = (e) => {
      if (!isTranslating || !websocket || websocket.readyState !== WebSocket.OPEN) {
        return;
      }

      const inputData = e.inputBuffer.getChannelData(0);
      
      // Convert Float32Array to Int16Array for transmission
      const pcmData = new Int16Array(inputData.length);
      for (let i = 0; i < inputData.length; i++) {
        const s = Math.max(-1, Math.min(1, inputData[i]));
        pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }

      // Send to backend
      websocket.send(pcmData.buffer);
    };

    console.log('Audio capture initialized');
    return true;
  } catch (e) {
    console.error('Failed to initialize audio capture:', e);
    return false;
  }
}

// Connect to WebSocket backend
function connectWebSocket() {
  return new Promise((resolve, reject) => {
    websocket = new WebSocket(WS_URL);

    websocket.onopen = () => {
      console.log('WebSocket connected');
      // Send settings
      websocket.send(JSON.stringify({
        type: 'config',
        voice: settings.voice
      }));
      resolve();
    };

    websocket.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      
      if (data.type === 'transcript') {
        // Update transcript
        chrome.runtime.sendMessage({
          type: 'transcriptUpdate',
          text: data.text
        });
      } else if (data.type === 'language') {
        // Language detected
        chrome.runtime.sendMessage({
          type: 'languageDetected',
          language: data.language
        });
      } else if (data.type === 'audio') {
        // Received translated audio
        const audioData = Uint8Array.from(atob(data.audio), c => c.charCodeAt(0));
        queueAudio(audioData);
      }
    };

    websocket.onerror = (error) => {
      console.error('WebSocket error:', error);
      reject(error);
    };

    websocket.onclose = () => {
      console.log('WebSocket closed');
      if (isTranslating) {
        // Try to reconnect
        setTimeout(connectWebSocket, 2000);
      }
    };
  });
}

// Queue and play translated audio
function queueAudio(audioData) {
  audioQueue.push(audioData);
  if (!isPlayingAudio) {
    playNextAudio();
  }
}

async function playNextAudio() {
  if (audioQueue.length === 0) {
    isPlayingAudio = false;
    return;
  }

  isPlayingAudio = true;
  const audioData = audioQueue.shift();

  try {
    const blob = new Blob([audioData], { type: 'audio/mp3' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    
    audio.onended = () => {
      URL.revokeObjectURL(url);
      playNextAudio();
    };
    
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      playNextAudio();
    };

    await audio.play();
  } catch (e) {
    console.error('Error playing audio:', e);
    playNextAudio();
  }
}

// Start translation
async function startTranslation(newSettings) {
  if (isTranslating) return;

  settings = { ...settings, ...newSettings };
  
  try {
    await connectWebSocket();
    const success = await initAudioCapture();
    
    if (success) {
      isTranslating = true;
      showOverlay('🎬 Translation Active');
      console.log('Translation started');
    }
  } catch (e) {
    console.error('Failed to start translation:', e);
    showOverlay('❌ Failed to connect to backend');
  }
}

// Stop translation
function stopTranslation() {
  isTranslating = false;

  if (websocket) {
    websocket.close();
    websocket = null;
  }

  if (processor) {
    processor.disconnect();
    processor = null;
  }

  if (mediaStreamSource) {
    mediaStreamSource.disconnect();
    mediaStreamSource = null;
  }

  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }

  audioQueue = [];
  isPlayingAudio = false;

  hideOverlay();
  console.log('Translation stopped');

  chrome.runtime.sendMessage({ type: 'translationStopped' });
}

// Show status overlay on video
function showOverlay(text) {
  let overlay = document.getElementById('yt-translator-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'yt-translator-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 80px;
      right: 20px;
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 10px 16px;
      border-radius: 8px;
      font-size: 14px;
      font-family: 'Segoe UI', sans-serif;
      z-index: 9999;
      display: flex;
      align-items: center;
      gap: 8px;
    `;
    document.body.appendChild(overlay);
  }
  overlay.textContent = text;
  overlay.style.display = 'flex';
}

function hideOverlay() {
  const overlay = document.getElementById('yt-translator-overlay');
  if (overlay) {
    overlay.style.display = 'none';
  }
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'startTranslation') {
    startTranslation(message.settings);
    sendResponse({ success: true });
  } else if (message.action === 'stopTranslation') {
    stopTranslation();
    sendResponse({ success: true });
  } else if (message.action === 'getStatus') {
    sendResponse({ isTranslating });
  }
  return true;
});

// Clean up on page unload
window.addEventListener('beforeunload', () => {
  if (isTranslating) {
    stopTranslation();
  }
});

console.log('YouTube Translator content script loaded');
