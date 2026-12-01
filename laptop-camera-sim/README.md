# Laptop camera simulator (no Raspberry Pi needed)

`laptop_camera.py` stands in for the Raspberry Pi Zero camera node. It speaks the same
WebSocket protocol (`backend/docs/device-protocol.md`) but captures from your laptop
webcam, so the backend, AI service and web app run exactly as with the real Pi.

| Pi Zero hardware | Simulator |
|---|---|
| Pi Camera (OV5647) | laptop webcam (`--camera 0`, `1`, ...) |
| WS2812 ring 3·2·1 countdown | big countdown in the preview window |
| Flash LED | white flash in the preview |
| SG90 servo −40° / 0° / +40° | shown and logged; all shots use the same view (`--simulate-pan` crops left/centre/right instead) |

## 1. Start the platform

From the repo root:

```bash
docker compose up -d --build
docker compose exec backend node prisma/seed.js   # first time only: teacher, room, device, students
```

## 2. Start the simulator

```bash
cd laptop-camera-sim
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python laptop_camera.py
```

With no options, it connects to `ws://localhost:3000` using the seed's device token.
A preview window opens; press `q` in it to quit. You should see
`welcome: device #1, room 1` in the log.

| Option | Default | |
|---|---|---|
| `--server` | `ws://localhost:3000` | backend running on another PC: `ws://192.168.1.10:3000` |
| `--token` | seed token | another device's token (`POST /api/devices`) |
| `--camera` | `0` | webcam index |
| `--width` / `--height` | 1920×1080 | the webcam gives its closest supported size |
| `--quality` | 85 | JPEG quality |
| `--simulate-pan` | off | crop the image per servo position |
| `--no-preview` | off | no window |

The same options can be set with the `SERVER_URL`, `DEVICE_TOKEN` and `CAMERA_INDEX` environment variables.

## 3. Take a roll call

1. Open http://localhost:8080 (login `prof@elghayeb.local` / `prof12345`). The camera shows online.
2. Enrol yourself: add a student and upload 2–3 photos of your face.
3. Open a session and start the roll call. The countdown appears in the preview, 3 frames
   go to the backend, and you should be marked present.
