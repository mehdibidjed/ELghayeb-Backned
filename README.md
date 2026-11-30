# El Ghayeb — Projet Complet (Hardware & Software)
**Système d'appel automatique et d'analyse de comportement par vision par ordinateur & IoT**
*Promotion Ingénieur 5e année Génie Logiciel — Pr Chaouche*

---

## 🗂️ Architecture Globale du Projet

Le projet est entièrement unifié et structuré localement dans ce dossier :

```
el-ghayeb-all/
├── hardware/                  # NŒUDS CAPTEURS (IoT & Caméra)
│   ├── pizero/                # Nœud Principal : Raspberry Pi Zero W v1.1 + Caméra v1.3 (OV5647)
│   │   ├── main.py            # Point d'entrée & gestionnaire de cycle de vie
│   │   ├── camera_capture.py  # Capture ultra-rapide en RAM (zéro écriture SD)
│   │   ├── device_client.py   # Client WebSocket binaire & protocole El Ghayeb
│   │   ├── servo_control.py   # Pilotage servomoteur SG90 (balayage -40° / 0° / +40°)
│   │   ├── led_ring.py        # Animations anneau 12 WS2812 (3..2..1 compte à rebours)
│   │   ├── config.py          # Configuration IP, Token, pins GPIO
│   │   ├── setup.sh           # Script d'installation automatique 1-clic sur Pi Zero
│   │   └── PI_ZERO_HARDWARE_GUIDE.md
│   │
│   └── esp32cam/              # Nœud Alternatif : ESP32-CAM (AI-Thinker + OV5640 / OV2640)
│       ├── platformio.ini     # Projet PlatformIO C++ complet
│       ├── src/ & include/    # Code modulaire C++
│       ├── arduino_ide/       # Fichier .ino autonome pour l'IDE Arduino
│       └── HARDWARE_GUIDE.md  # Guide de câblage et de flash
│
├── backend/                   # SERVEUR BACKEND (Node.js 20 LTS + Express)
│   ├── src/
│   │   ├── server.js          # Serveur HTTP + Passerelle WS (/ws/device) + Socket.IO
│   │   ├── routes/            # API REST (/api/sessions, /api/attendance, /api/auth...)
│   │   ├── gateways/          # WebSocket passerelle caméra & Socket.IO enseignant
│   │   ├── jobs/              # Files de tâches BullMQ + Redis
│   │   └── drivers/           # Pilotes de caméra (PiZeroDriver)
│   ├── prisma/                # Schéma PostgreSQL + script de seed
│   └── package.json
│
├── ai-service/                # MOTEUR D'INTELLIGENCE ARTIFICIELLE (Python FastAPI)
│   ├── elghayeb_ai/
│   │   ├── face.py            # Modèle 1 : Reconnaissance faciale (SCRFD + ArcFace 512-d)
│   │   ├── matcher.py         # Algorithme d'appariement hongrois multi-angles
│   │   └── behavior/          # Modèle 2 : YOLOv8n-pose (17 points) + détection téléphone
│   └── requirements.txt
│
├── frontend/                  # PLATEFORME WEB ENSEIGNANT (React + Vite)
│   ├── src/
│   │   ├── App.jsx            # Écran "Séance en direct" conforme à la planche 5
│   │   ├── api/client.js      # Client API REST avec authentification JWT
│   │   └── api/socket.js      # Client Socket.IO temps réel
│   ├── index.html
│   └── package.json
│
└── docker-compose.yml         # Déploiement complet en un clic (Postgres + Redis + AI + Backend + Frontend)
```

---

## ⚡ Démarrage Rapide

### 1. Lancer l'ensemble de la plateforme logicielle (Backend + IA + Frontend)
À la racine de `el-ghayeb-all` :

```bash
# Lancement de toute la pile logicielle avec Docker
docker compose up -d --build
```

Ou en mode développement local :
```bash
# 1. Base de données et cache
docker compose up -d postgres redis

# 2. Service IA
cd ai-service
python -m venv .venv && source .venv/bin/activate # ou .venv\Scripts\activate sur Windows
pip install -r requirements.txt
uvicorn elghayeb_ai.main:app --port 8000

# 3. Backend
cd ../backend
npm install
npx prisma migrate dev
npm run db:seed               # Affiche le DEVICE_TOKEN pour la caméra
npm run dev

# 4. Frontend Web Enseignant
cd ../frontend
npm install
npm run dev                   # Accessible sur http://localhost:5173
```

---

### 2. Configuration & Démarrage du Nœud Capteur (Raspberry Pi Zero W)

1. Ouvrez `hardware/pizero/config.py` et indiquez :
   ```python
   BACKEND_HOST = "IP_DE_VOTRE_SERVEUR"  # ex: 192.168.1.100
   DEVICE_TOKEN = "VOTRE_TOKEN_AFFICHE_PAR_LE_SEED"
   ```
2. Copiez le dossier sur votre Pi Zero :
   ```bash
   scp -r hardware/pizero pi@<IP_PI_ZERO>:~/elghayeb-pizero
   ```
3. Sur le Pi Zero :
   ```bash
   cd ~/elghayeb-pizero
   chmod +x setup.sh
   ./setup.sh
   sudo systemctl enable --now elghayeb-camera
   ```

---

## 👨‍🏫 Identifiants de Démonstration (Plateforme Web)
- **URL Web :** `http://localhost:5173` (ou `http://localhost:80` avec Docker)
- **Email :** `prof@elghayeb.local`
- **Mot de passe :** `prof12345`
