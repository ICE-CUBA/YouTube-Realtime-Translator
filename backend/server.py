#!/usr/bin/env python3
"""
Real-time YouTube Audio Translation Backend Server

Receives audio chunks via WebSocket, transcribes and translates using Whisper,
generates English TTS, and sends back translated audio.
"""

import asyncio
import base64
import io
import json
import logging
import os
import tempfile
import wave
from collections import deque
from typing import Optional

import numpy as np
import edge_tts
from aiohttp import web
from aiohttp.web import WebSocketResponse
from faster_whisper import WhisperModel

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Configuration
SAMPLE_RATE = 16000
CHUNK_DURATION = 3  # seconds of audio to accumulate before processing
MODEL_SIZE = "tiny"  # tiny, base, small, medium, large-v2

# Global model instance
whisper_model: Optional[WhisperModel] = None


def load_model():
    """Load Whisper model."""
    global whisper_model
    if whisper_model is None:
        logger.info(f"Loading Whisper model ({MODEL_SIZE})...")
        whisper_model = WhisperModel(
            MODEL_SIZE,
            device="cpu",  # Use "cuda" if GPU available
            compute_type="int8"
        )
        logger.info("Model loaded!")
    return whisper_model


class AudioTranslator:
    """Handles real-time audio translation for a single client."""
    
    def __init__(self, websocket: WebSocketResponse, voice: str = "en-US-AriaNeural"):
        self.websocket = websocket
        self.voice = voice
        self.audio_buffer = deque(maxlen=SAMPLE_RATE * 30)  # Max 30 seconds buffer
        self.is_processing = False
        self.detected_language = None
        self.last_transcript = ""
        
    async def process_audio_chunk(self, pcm_data: bytes):
        """Add audio chunk to buffer."""
        # Convert bytes to numpy array
        audio_array = np.frombuffer(pcm_data, dtype=np.int16).astype(np.float32) / 32768.0
        self.audio_buffer.extend(audio_array)
        
        # Check if we have enough audio to process
        buffer_duration = len(self.audio_buffer) / SAMPLE_RATE
        
        if buffer_duration >= CHUNK_DURATION and not self.is_processing:
            await self.transcribe_and_translate()
    
    async def transcribe_and_translate(self):
        """Transcribe buffered audio and translate to English."""
        if self.is_processing or len(self.audio_buffer) < SAMPLE_RATE:
            return
            
        self.is_processing = True
        
        try:
            # Get audio from buffer
            audio_data = np.array(list(self.audio_buffer))
            self.audio_buffer.clear()
            
            # Skip if audio is too quiet (silence)
            if np.max(np.abs(audio_data)) < 0.01:
                self.is_processing = False
                return
            
            model = load_model()
            
            # Transcribe with translation to English
            segments, info = model.transcribe(
                audio_data,
                task="translate",  # Translate to English
                language=None,  # Auto-detect
                vad_filter=True,  # Filter out non-speech
                vad_parameters=dict(
                    min_silence_duration_ms=500,
                    speech_pad_ms=200
                )
            )
            
            # Collect transcript
            transcript_parts = []
            for segment in segments:
                transcript_parts.append(segment.text.strip())
            
            transcript = " ".join(transcript_parts)
            
            # Skip if empty or same as last
            if not transcript or transcript == self.last_transcript:
                self.is_processing = False
                return
            
            self.last_transcript = transcript
            
            # Send detected language
            if info.language != self.detected_language:
                self.detected_language = info.language
                await self.websocket.send_json({
                    "type": "language",
                    "language": info.language
                })
            
            # Send transcript
            await self.websocket.send_json({
                "type": "transcript",
                "text": transcript
            })
            
            logger.info(f"[{info.language}] {transcript[:100]}...")
            
            # Generate TTS
            await self.generate_tts(transcript)
            
        except Exception as e:
            logger.error(f"Transcription error: {e}")
        finally:
            self.is_processing = False
    
    async def generate_tts(self, text: str):
        """Generate English TTS and send to client."""
        try:
            communicate = edge_tts.Communicate(text, self.voice)
            
            # Collect audio data
            audio_data = io.BytesIO()
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    audio_data.write(chunk["data"])
            
            # Send audio as base64
            audio_data.seek(0)
            audio_base64 = base64.b64encode(audio_data.read()).decode('utf-8')
            
            await self.websocket.send_json({
                "type": "audio",
                "audio": audio_base64
            })
            
        except Exception as e:
            logger.error(f"TTS error: {e}")


async def websocket_handler(request):
    """Handle WebSocket connections."""
    ws = WebSocketResponse()
    await ws.prepare(request)
    
    logger.info("Client connected")
    translator = None
    
    try:
        async for msg in ws:
            if msg.type == web.WSMsgType.TEXT:
                # Configuration message
                data = json.loads(msg.data)
                if data.get("type") == "config":
                    voice = data.get("voice", "en-US-AriaNeural")
                    translator = AudioTranslator(ws, voice)
                    logger.info(f"Configured with voice: {voice}")
                    
            elif msg.type == web.WSMsgType.BINARY:
                # Audio data
                if translator:
                    await translator.process_audio_chunk(msg.data)
                    
            elif msg.type == web.WSMsgType.ERROR:
                logger.error(f"WebSocket error: {ws.exception()}")
                break
                
    except Exception as e:
        logger.error(f"Connection error: {e}")
    finally:
        logger.info("Client disconnected")
    
    return ws


async def health_handler(request):
    """Health check endpoint."""
    return web.json_response({
        "status": "ok",
        "model": MODEL_SIZE,
        "model_loaded": whisper_model is not None
    })


async def cors_middleware(app, handler):
    """CORS middleware for browser extension."""
    async def middleware_handler(request):
        if request.method == "OPTIONS":
            response = web.Response()
        else:
            response = await handler(request)
        
        response.headers['Access-Control-Allow-Origin'] = '*'
        response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Content-Type'
        return response
    
    return middleware_handler


def create_app():
    """Create and configure the application."""
    app = web.Application(middlewares=[cors_middleware])
    
    app.router.add_get('/ws', websocket_handler)
    app.router.add_get('/health', health_handler)
    
    return app


async def main():
    """Main entry point."""
    # Pre-load model
    load_model()
    
    app = create_app()
    runner = web.AppRunner(app)
    await runner.setup()
    
    site = web.TCPSite(runner, 'localhost', 8765)
    await site.start()
    
    logger.info("=" * 50)
    logger.info("YouTube Real-time Translator Backend")
    logger.info("=" * 50)
    logger.info("Server running at http://localhost:8765")
    logger.info("WebSocket endpoint: ws://localhost:8765/ws")
    logger.info("Health check: http://localhost:8765/health")
    logger.info("=" * 50)
    logger.info("Press Ctrl+C to stop")
    
    # Keep running
    while True:
        await asyncio.sleep(3600)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("Server stopped")
