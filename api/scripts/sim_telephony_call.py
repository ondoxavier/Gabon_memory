"""Appel simulé vers le worker téléphonie (sans téléphone ni SIP).

Dispatch de l agent « ayem » dans une salle LiveKit, participant fictif au micro
silencieux, succès dès que la piste audio d Ayem arrive. Utilise LIVEKIT_* du .env.

    cd api && .venv/bin/python scripts/sim_telephony_call.py
"""
import asyncio, os, time
from pathlib import Path
from dotenv import load_dotenv
ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env"); load_dotenv(ROOT / "api" / ".env")
from livekit import api, rtc

ROOM = f"test-ayem-{int(time.time())}"
AGENT = os.getenv("SIM_AGENT_NAME") or os.getenv("LIVEKIT_AGENT_NAME") or "ayem"
# SIM_TEXT : message texte envoyé comme un tour utilisateur (déclenche les outils).
TEXT = os.getenv("SIM_TEXT", "")
# SIM_WAIT : secondes d attente après le texte pour observer les logs du worker.
WAIT = float(os.getenv("SIM_WAIT", "0"))

async def main():
    lk = api.LiveKitAPI()
    try:
        d = await lk.agent_dispatch.create_dispatch(
            api.CreateAgentDispatchRequest(agent_name=AGENT, room=ROOM, metadata="e2e")
        )
        print("dispatch:", d.id, "room:", d.room)
        token = (api.AccessToken().with_identity("caller-sim").with_name("Caller")
                 .with_grants(api.VideoGrants(room_join=True, room=ROOM)).to_jwt())
        room = rtc.Room()
        got_audio = asyncio.Event()
        frames = {"n": 0}

        @room.on("track_subscribed")
        def _on_track(track, pub, participant):
            print("track from", participant.identity, track.kind)
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                async def pump():
                    stream = rtc.AudioStream(track)
                    async for ev in stream:
                        frames["n"] += 1
                        if frames["n"] >= 50:
                            got_audio.set()
                            break
                asyncio.create_task(pump())

        @room.on("participant_connected")
        def _on_p(p):
            print("participant:", p.identity, "kind:", p.kind)

        await room.connect(os.environ["LIVEKIT_URL"], token)
        # micro simulé : silence 16 kHz mono
        src = rtc.AudioSource(16000, 1)
        track = rtc.LocalAudioTrack.create_audio_track("mic", src)
        await room.local_participant.publish_track(track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        frame = rtc.AudioFrame.create(16000, 1, 160)
        async def feed():
            while not got_audio.is_set():
                await src.capture_frame(frame)
                await asyncio.sleep(0.01)
        feeder = asyncio.create_task(feed())
        try:
            await asyncio.wait_for(got_audio.wait(), timeout=45)
            print("OK: audio de l'agent reçu, trames =", frames["n"])
            if TEXT:
                await asyncio.sleep(6)  # laisse la salutation se terminer
                await room.local_participant.send_text(TEXT, topic="lk.chat")
                print("texte envoyé :", TEXT)
            if WAIT:
                await asyncio.sleep(WAIT)
        except asyncio.TimeoutError:
            print("KO: aucun audio agent en 45 s")
        feeder.cancel()
        await room.disconnect()
        await lk.room.delete_room(api.DeleteRoomRequest(room=ROOM))
    finally:
        await lk.aclose()

asyncio.run(main())
