"""
ASGI config — HTTP Django + WebSocket Gemini Live (`/ws/live`).
Lancer avec uvicorn pour le mode Live :
  uvicorn config.asgi:application --host 0.0.0.0 --port 8000
"""

import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from django.core.asgi import get_asgi_application

django_asgi = get_asgi_application()


async def application(scope, receive, send):
    if scope["type"] == "websocket":
        path = scope.get("path") or ""
        if path.rstrip("/").endswith("/ws/live") or path.endswith("/ws/live/"):
            from assistant.live_ws import live_voice_app

            await live_voice_app(scope, receive, send)
            return
        await send({"type": "websocket.close", "code": 4404})
        return

    await django_asgi(scope, receive, send)
