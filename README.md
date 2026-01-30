# 🎬 YouTube Real-time Translator

A Chrome extension + local backend that provides **real-time English audio translation** for any YouTube video.

Watch videos in any language and hear them in English as they play!

## ✨ Features

- 🌍 **90+ Languages** - Auto-detects source language
- 🎙️ **Real-time Translation** - ~3 second delay
- 🔊 **Natural English Speech** - Multiple voice options
- 📝 **Live Transcript** - See translated text as you watch
- 🎚️ **Volume Control** - Adjust original audio level

## 🏗️ Architecture

```
┌─────────────────────┐     WebSocket      ┌─────────────────────┐
│  Chrome Extension   │ ◄──────────────────► │   Python Backend    │
│  (captures audio)   │     Audio/Text      │  (Whisper + TTS)    │
└─────────────────────┘                     └─────────────────────┘
```

1. Extension captures YouTube video audio
2. Sends audio chunks to local backend via WebSocket
3. Backend transcribes & translates using Faster-Whisper
4. Backend generates English speech using Edge TTS
5. Extension plays translated audio

## 📦 Installation

### 1. Backend Setup

```bash
cd backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Run server
python server.py
```

The server will start at `http://localhost:8765`

### 2. Extension Setup

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select the `extension` folder

### 3. Usage

1. Start the backend server (`python server.py`)
2. Open any YouTube video
3. Click the extension icon
4. Click "Start Translation"
5. Enjoy the video in English!

## ⚙️ Configuration

### Voice Options

| Voice | Description |
|-------|-------------|
| Aria | Female, US English (default) |
| Guy | Male, US English |
| Sonia | Female, UK English |
| Ryan | Male, UK English |
| Natasha | Female, Australian English |

### Original Audio Volume

Reduce the original audio while translation plays:
- Mute (0%)
- 10%
- 20% (default)
- 50%

## 🔧 Technical Details

### Backend

- **Faster-Whisper**: Optimized Whisper implementation for faster transcription
- **Edge TTS**: Microsoft's neural TTS (free, high quality)
- **WebSocket**: Real-time bidirectional communication

### Extension

- **Manifest V3**: Latest Chrome extension format
- **Web Audio API**: Captures video audio stream
- **Tab Capture**: Accesses YouTube video audio

## ⚠️ Limitations

- ~3 second delay (inherent in speech-to-speech translation)
- Requires local backend running
- CPU-intensive (use GPU for better performance)
- Works best with clear speech (not music/sfx)

## 🚀 Performance Tips

1. Use a GPU (set `device="cuda"` in server.py)
2. Use smaller Whisper model for speed (`tiny` or `base`)
3. Close other Chrome tabs to reduce CPU usage

## 📝 License

MIT

## 🙏 Credits

- [Faster-Whisper](https://github.com/guillaumekln/faster-whisper) - Fast Whisper implementation
- [Edge-TTS](https://github.com/rany2/edge-tts) - Microsoft Edge TTS
- [OpenAI Whisper](https://github.com/openai/whisper) - Original speech recognition model
