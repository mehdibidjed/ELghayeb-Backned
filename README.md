# El Ghayeb — Version finale

**Appel automatique par reconnaissance faciale, suivi de la présence et assistant IA**
*Projet IoT — Ingénieur 5e année Génie Logiciel — Pr Chaouche — 2026/2027*

Une caméra **Raspberry Pi Zero** placée dans la salle prend 3 photos (gauche · centre · droite)
quand l'enseignant lance l'appel. Le backend les envoie au service IA, qui reconnaît les visages
des étudiants enrôlés et marque chacun **présent**, **absent** ou **à vérifier**. L'enseignant suit
tout en direct sur la plateforme web, corrige si besoin, et interroge un **assistant IA**
(« taux de présence de la semaine passée ? », « génère le PDF de novembre »).

Pas de Raspberry Pi sous la main ? Le **simulateur webcam** (`laptop-camera-sim/`) le remplace :
le backend ne voit aucune différence.

---

## Sommaire

1. [Architecture](#1-architecture)
2. [Prérequis](#2-prérequis)
3. [Lancer la plateforme](#3-lancer-la-plateforme)
4. [Option A — Simuler la caméra avec la webcam du laptop](#4-option-a--simuler-la-caméra-avec-la-webcam-du-laptop)
5. [Option B — Intégrer la vraie caméra Raspberry Pi Zero](#5-option-b--intégrer-la-vraie-caméra-raspberry-pi-zero)
6. [Faire un appel](#6-faire-un-appel)
7. [Assistant IA (DeepSeek) et rapports PDF](#7-assistant-ia-deepseek-et-rapports-pdf)
8. [Données de démonstration](#8-données-de-démonstration)
9. [Structure du dépôt](#9-structure-du-dépôt)
10. [Dépannage](#10-dépannage)

---

## 1. Architecture

```
 ┌──────────────────────┐   WebSocket /ws/device    ┌───────────────────────────┐   HTTP   ┌──────────────────────┐
 │ Caméra de la salle   │ ◄── ordre "capture" ───── │ Backend (Node 20/Express) │ ───────► │ Service IA (FastAPI) │
 │ · Raspberry Pi Zero  │ ─── 3 JPEG (G·C·D) ─────► │ · API REST + JWT          │          │ · InsightFace        │
 │ · ou webcam (simul.) │                           │ · BullMQ (Redis)          │ ◄─────── │   buffalo_l (ArcFace)│
 └──────────────────────┘                           │ · PostgreSQL (Prisma)     │ présents │ · appariement hongrois│
                                                    │ · Assistant LLM + PDF     │          └──────────────────────┘
 ┌──────────────────────┐   REST + Socket.IO        │                           │   HTTPS  ┌──────────────────────┐
 │ Web enseignant       │ ◄───────────────────────► │                           │ ───────► │ DeepSeek (LLM)       │
 │ (React + Vite)       │   temps réel              └───────────────────────────┘          └──────────────────────┘
 └──────────────────────┘
```

| Service | Technologie | Port sur le laptop |
|---|---|---|
| Web enseignant | React + Vite, servi par nginx | **8080** |
| Backend | Node.js 20, Express, Socket.IO, ws | **3000** |
| Service IA | Python 3.12, FastAPI, InsightFace | 8000 |
| Base de données | PostgreSQL 16 | 5433 |
| File de tâches | Redis 7 | 6380 |

Les images ne sont **jamais stockées** : seuls les vecteurs de visage (512 nombres) et les résultats le sont.

---

## 2. Prérequis

- **Docker** et **Docker Compose v2** (`docker compose version`)
- **Node.js 20+** (seulement pour le script de démonstration)
- **Python 3.10+** (seulement pour le simulateur webcam)
- ~5 Go d'espace disque libre (images Docker + modèle de visage de 280 Mo)

---

## 3. Lancer la plateforme

Toutes les commandes se lancent à la racine du dépôt.

### 3.1 Configuration (une seule fois)

```bash
cp .env.example .env
```

Puis ouvrez `.env` et collez votre clé DeepSeek (facultatif : sans clé, tout fonctionne sauf l'assistant) :

```env
DEEPSEEK_API_KEY=sk-...
```

> `.env` est ignoré par git : **ne commitez jamais la clé**.

### 3.2 Démarrage

```bash
docker compose up -d --build
```

Au premier démarrage, le service IA télécharge le modèle de visage (~280 Mo). Attendez qu'il soit prêt :

```bash
docker compose logs -f ai        # attendre "Application startup complete", puis Ctrl+C
curl localhost:3000/api/health   # doit répondre "status":"ok" avec db, redis et ai à ok
```

### 3.3 Données initiales (une seule fois)

```bash
docker compose exec backend node prisma/seed.js
```

Cela crée : l'administrateur, l'enseignant, le groupe **GL5-G2**, la salle **S12**, la caméra
**pi-zero-s12** et une séance en cours.

| Compte | Email | Mot de passe |
|---|---|---|
| Enseignant | `prof@elghayeb.local` | `prof12345` |
| Administrateur | `admin@elghayeb.local` | `admin12345` |

Le **jeton de la caméra** (utilisé par le simulateur et par le Pi) est fixe en développement :
`dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR`.

Ouvrez ensuite **http://localhost:8080**.

### 3.4 Arrêter

```bash
docker compose down        # les données restent (volumes Docker)
```

> **Ports déjà pris ?** Si votre machine a déjà PostgreSQL, Redis ou Apache, les ports par défaut
> sont décalés (5433, 6380, 8080). Pour en changer, ajoutez dans `.env` : `WEB_PORT=...`,
> `POSTGRES_PORT=...`, `REDIS_PORT=...`.

---

## 4. Option A — Simuler la caméra avec la webcam du laptop

`laptop-camera-sim/laptop_camera.py` parle exactement le même protocole que le Raspberry Pi
(`backend/docs/device-protocol.md`), mais capture avec la webcam.

| Matériel du Pi Zero | Dans le simulateur |
|---|---|
| Caméra OV5647 | webcam du laptop |
| Anneau 12 LED WS2812 (compte à rebours 3·2·1) | gros chiffres dans la fenêtre d'aperçu |
| LED flash | flash blanc dans l'aperçu |
| Servo SG90 (−40° / 0° / +40°) | affiché ; les 3 photos ont le même cadrage (`--simulate-pan` recadre gauche/centre/droite) |

### 4.1 Installation (une seule fois)

```bash
cd laptop-camera-sim
python3 -m venv .venv
source .venv/bin/activate            # Windows : .venv\Scripts\activate
pip install -r requirements.txt
```

### 4.2 Lancement

```bash
cd laptop-camera-sim
source .venv/bin/activate
python laptop_camera.py
```

Une fenêtre d'aperçu s'ouvre et le terminal affiche `welcome: device #1, room 1` : la caméra
apparaît **en ligne** sur le site. Touche `q` dans la fenêtre pour quitter.

| Option | Défaut | Utilité |
|---|---|---|
| `--server` | `ws://localhost:3000` | backend sur une autre machine : `ws://192.168.1.17:3000` |
| `--token` | jeton du seed | autre caméra |
| `--camera` | `0` | mauvaise webcam ? essayez `1` |
| `--width` / `--height` | 1920×1080 | la webcam prend la taille la plus proche qu'elle supporte |
| `--quality` | 85 | qualité JPEG |
| `--simulate-pan` | non | recadre l'image selon la position du servo |
| `--no-preview` | non | sans fenêtre |

> Le simulateur et le Pi utilisent **le même jeton** : n'en lancez **qu'un seul à la fois**
> (sinon le backend coupe l'un pour l'autre en boucle).

---

## 5. Option B — Intégrer la vraie caméra Raspberry Pi Zero

Le code du Pi est dans `hardware/pizero/`. Le guide matériel complet (câblage, activation
caméra) est dans [`hardware/pizero/PI_ZERO_HARDWARE_GUIDE.md`](hardware/pizero/PI_ZERO_HARDWARE_GUIDE.md).

### 5.1 Matériel

- Raspberry Pi Zero W (v1.1) avec Raspberry Pi OS (Bookworm ou Bullseye), Wi-Fi configuré, SSH activé
- Caméra v1.3 (OV5647) sur le connecteur CSI
- Servo SG90, anneau 12 LED WS2812, LED flash (facultatifs : le code fonctionne sans)
- Boîtier imprimé en 3D : branche `main`, dossier `hardware/enclosure`

| Composant | GPIO (BCM) | Broche physique |
|---|---|---|
| Alimentation 5 V servo + LED | — | 2 ou 4 |
| Masse commune | — | 6 ou 14 |
| Signal servo SG90 (fil orange) | GPIO 14 | 8 |
| DIN anneau WS2812 | GPIO 18 | 12 |
| LED flash (via transistor) | GPIO 4 | 7 |

### 5.2 Réseau : le Pi doit joindre le backend

1. Le laptop (qui fait tourner Docker) et le Pi doivent être sur **le même réseau Wi-Fi**.
2. Trouvez l'adresse IP du laptop :
   ```bash
   hostname -I | awk '{print $1}'     # ex. 192.168.1.17
   ```
3. Autorisez le port 3000 si le pare-feu est actif sur le laptop :
   ```bash
   sudo ufw allow 3000/tcp
   ```
4. Depuis le Pi, vérifiez que le backend répond :
   ```bash
   curl http://192.168.1.17:3000/api/health
   ```

### 5.3 Configuration du Pi

Dans `hardware/pizero/config.py`, réglez au minimum :

```python
BACKEND_HOST = os.getenv("BACKEND_HOST", "192.168.1.17")   # IP du laptop
DEVICE_TOKEN = os.getenv("DEVICE_TOKEN", "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR")  # jeton du seed
```

Autres réglages utiles du même fichier : `CAMERA_WIDTH`/`CAMERA_HEIGHT` (1920×1080 par défaut ;
2592×1944 = pleine résolution OV5647, mieux pour le fond d'une salle de 8 m), `SERVO_PIN`,
`WS2812_PIN`, `ENABLE_HARDWARE=false` pour tester sans servo ni LED.

### 5.4 Déploiement

Depuis le laptop :

```bash
scp -r hardware/pizero pi@<IP_DU_PI>:~/elghayeb-pizero
```

Sur le Pi (`ssh pi@<IP_DU_PI>`) :

```bash
cd ~/elghayeb-pizero
chmod +x setup.sh
./setup.sh                                   # paquets, environnement Python, service systemd
~/elghayeb-venv/bin/python3 main.py          # premier test en direct (Ctrl+C pour arrêter)
```

Le terminal doit afficher `Successfully connected to backend WebSocket!` puis
`Server Welcome acknowledged! Device ID: 1, Room: 1`. Sur le site, la caméra passe **en ligne**.

### 5.5 Démarrage automatique

```bash
sudo systemctl enable --now elghayeb-camera
journalctl -u elghayeb-camera -f             # logs en direct
```

Le Pi se reconnecte tout seul si le backend redémarre ou si le Wi-Fi coupe.

### 5.6 Avant de passer au Pi

- **Arrêtez le simulateur webcam** (même jeton, voir §4).
- Placez la caméra face à la classe, à hauteur de tête ou au-dessus ; un visage doit faire au moins
  30–40 pixels de large sur la photo pour être reconnu.

### 5.7 Une caméra par salle (pour aller plus loin)

Le jeton du seed sert au développement. Pour une vraie installation, un administrateur crée une
caméra par salle, et le jeton n'est affiché qu'une fois :

```bash
TOKEN=$(curl -s localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@elghayeb.local","password":"admin12345"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
curl -s localhost:3000/api/devices -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"pi-zero-s14","roomId":2}'
# → { "device": {...}, "token": "dev_..." }  à mettre dans DEVICE_TOKEN du Pi de cette salle
```

Une seule caméra par salle : le backend envoie l'ordre de capture à la caméra de la salle de la séance.

---

## 6. Faire un appel

1. **Enrôler les étudiants** (onglet *Étudiants*) : ajoutez l'étudiant et une photo de visage
   (une seule personne, bien éclairée, de face). Si la photo est refusée, le message dit pourquoi.
2. **Ouvrir la séance** du jour (ou en créer une).
3. Cliquer **Lancer l'appel** : compte à rebours 3·2·1, 3 photos (G·C·D), analyse (~1 min sur CPU).
4. Les étudiants apparaissent **présent** (similarité ≥ 0,45), **à vérifier** (0,35–0,45) ou
   **absent**. Un clic sur le statut le corrige à la main.

---

## 7. Assistant IA (DeepSeek) et rapports PDF

Bouton **💬 Assistant** en bas à droite du site (visible si `DEEPSEEK_API_KEY` est renseignée).

Exemples de questions :
- « Quel est le taux de présence aujourd'hui ? »
- « Taux de présence de la semaine passée pour le groupe GL5-G2 ? »
- « Qui a le plus d'absences ce mois-ci ? »
- « Est-ce que Mehdi Bidjed était présent cette semaine ? »
- « Génère le PDF de présence du 1er au 15 novembre » → bouton de téléchargement sous la réponse

Fonctionnement et sécurité :
- Le LLM **n'accède jamais à la base** et n'écrit pas de SQL : il appelle 5 outils que le backend
  exécute avec les droits de l'enseignant (un enseignant ne voit que **ses** séances, un admin tout).
- « Aujourd'hui », « semaine passée » (lundi → dimanche)… sont calculés en heure d'Alger.
- Taux = présents / (présents + absents + à vérifier) ; les séances sans appel sont signalées.
- Le PDF (`GET /api/reports/attendance.pdf?from=&to=[&groupId=]`) reprend exactement les mêmes chiffres.
- 30 questions max par 5 minutes et par enseignant ; historique gardé dans la table `assistant_messages`.
- Les noms et présences des étudiants sont envoyés à DeepSeek pour répondre (jamais les vecteurs de visage).

---

## 8. Données de démonstration

Pour remplir **la semaine passée** avec des présences aléatoires réalistes (utile pour tester
l'assistant et les PDF) :

1. Mettez une photo de visage par étudiant dans `demo-photos/<Prénom Nom>/` (déjà prévus :
   `Ahmed`, `Houssem Berkane`, `Iyad`, `Mehdi Bidjed`, avec leurs photos incluses dans le dépôt).
2. Lancez, avec la plateforme démarrée :
   ```bash
   cd backend
   npm install          # une seule fois
   npm run demo:week
   ```

Le script crée les étudiants manquants et enrôle leurs photos (ils seront reconnus par la caméra),
puis génère 2 à 3 séances par jour du dimanche au jeudi, avec une « habitude » de présence
différente par étudiant. Le relancer remplace la semaine. Options : `--week 2026-11-16`,
`--seed 42`, `--re-enroll`. Détails : [`demo-photos/README.md`](demo-photos/README.md).

---

## 9. Structure du dépôt

```
├── docker-compose.yml          Plateforme complète (Postgres, Redis, IA, backend, web)
├── .env.example                Modèle du fichier .env (clé DeepSeek, ports)
├── backend/                    Node.js 20 + Express
│   ├── src/
│   │   ├── server.js           HTTP + passerelle caméras (/ws/device) + Socket.IO
│   │   ├── routes/             API REST (auth, sessions, attendance, students, assistant, reports…)
│   │   ├── assistant/          Client DeepSeek, outils, boucle de conversation
│   │   ├── services/           Logique métier (appel, rapports, PDF…)
│   │   ├── gateways/ drivers/  Protocole caméra (Pi Zero)
│   │   └── jobs/               Files BullMQ (reconnaissance, comportement)
│   ├── prisma/                 Schéma PostgreSQL, migrations, seed
│   ├── scripts/                demo-week.js, device-simulator.js
│   ├── docs/device-protocol.md Protocole caméra ↔ backend
│   └── test/                   Tests (npm test)
├── ai-service/                 Python FastAPI
│   ├── elghayeb_ai/            API, appariement hongrois, comportement (YOLO)
│   └── vision_model/           Modèle de visage de l'équipe (InsightFace buffalo_l)
├── frontend/                   React + Vite (web enseignant + panneau assistant)
├── laptop-camera-sim/          Simulateur de caméra avec la webcam
├── hardware/pizero/            Code du Raspberry Pi Zero (caméra, servo, LED, WebSocket)
├── hardware/esp32cam/          Ancienne variante ESP32-CAM (non utilisée)
├── standalone-pizero/          Variante autonome tout-sur-le-Pi (Flask + SQLite, sans backend)
└── demo-photos/                Photos des étudiants pour le script de démonstration
```

---

## 10. Dépannage

| Problème | Solution |
|---|---|
| `address already in use` au démarrage | Un service local occupe le port : changez `WEB_PORT` / `POSTGRES_PORT` / `REDIS_PORT` dans `.env` |
| La caméra reste **hors ligne** | Vérifiez l'IP et le jeton dans `config.py` ; `curl http://<IP>:3000/api/health` depuis le Pi ; pare-feu (`sudo ufw allow 3000/tcp`) |
| Le simulateur et le Pi se déconnectent en boucle | Ils partagent le même jeton : n'en lancez qu'un |
| `401` à la connexion de la caméra | Jeton inconnu : relancez le seed ou créez une caméra (§5.7) |
| Photo d'enrôlement refusée | Une seule personne, visage net et éclairé ; le message indique le nombre de visages trouvés |
| Personne n'est reconnu | Étudiant enrôlé ? Visage assez grand sur la photo ? Essayez la pleine résolution sur le Pi |
| L'assistant n'apparaît pas | `DEEPSEEK_API_KEY` absente de `.env` → `docker compose up -d backend` après l'avoir ajoutée |
| L'assistant répond « clé rejetée » / « plus de crédit » | Vérifiez la clé et le solde sur le site de DeepSeek |
| Suivi de comportement indisponible (503) | Les modèles `yolov8n-pose.onnx` et `yolov8n.onnx` manquent dans `ai-service/models/` (export : `ai-service/models/export_models.py`) |

Logs : `docker compose logs -f backend ai` · Tests backend : `cd backend && npm test`
