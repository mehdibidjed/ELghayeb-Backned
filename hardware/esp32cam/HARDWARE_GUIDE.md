# El Ghayeb — Guide Complet du Responsable Matériel (Hardware Guide)
**Projet IoT & IA — Système d'appel et d'analyse d'attention en classe**

Ce guide détaille l'implémentation complète du nœud capteur **ESP32-CAM**, du câblage, du firmware, et de la procédure d'intégration avec le serveur central Node.js.

---

## 1. Schéma de Câblage & Brochage (Wiring & Pinout)

### Spécifications Matérielles :

| Composant | Broche ESP32-CAM | Signal / Rôle | Remarques importantes |
| :--- | :--- | :--- | :--- |
| **Servo Moteur SG90** | **GPIO 14** | Signal PWM (LEDC canal 2) | Angles : $-40^\circ$ (Gauche), $0^\circ$ (Centre), $+40^\circ$ (Droite) |
| **Anneau 12 LED WS2812** | **GPIO 13** | Données DIN (Neopixel) | La carte SD n'est pas utilisée pour libérer cette broche |
| **LED Flash intégrée** | **GPIO 4** | Éclairage d'appoint blanc | Déjà câblée sur la carte |
| **Alimentation Principale** | **5V & GND** | Entrée USB-C 5 V / 2 A | **Masse commune (GND)** impérative entre ESP32, Servo et LED |
| **Module Caméra** | Connecteur FPC | OV5640 5 MP (ou OV2640) | Objectif $66^\circ$, nappe 24 broches |
| **Flash / Programmation** | **U0T (TX) / U0R (RX)** | Série UART | FTDI 3.3V : **GPIO 0 relié à GND** au démarrage pour flasher |

```
                       ┌─────────────────────────┐
                       │  ALIMENTATION USB-C 5V  │
                       └───────────┬─────────────┘
                                   │ 5V & GND
         ┌─────────────────────────┼─────────────────────────┐
         │                         │                         │
         ▼                         ▼                         ▼
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│ ESP32-CAM        │      │ Anneau 12 WS2812 │      │ Servomoteur SG90 │
│ AI-Thinker       │      │                  │      │                  │
│                  │      │ VCC ───► 5V      │      │ Red ────► 5V     │
│ 5V   ◄── 5V      │      │ GND ───► GND     │      │ Brown ──► GND    │
│ GND  ◄── GND     │      │ DIN ◄─── GPIO 13 │      │ Orange ◄ GPIO 14 │
│                  │      └──────────────────┘      └──────────────────┘
│ [Condensateur]   │
│ 1000µF entre     │
│ 5V et GND        │
└──────────────────┘
```

> [!IMPORTANT]
> **Conseil anti-Brownout :** Le Wi-Fi de l'ESP32 et le servomoteur peuvent générer des chutes de tension brutales. Soudez un **condensateur électrolytique de 470 µF à 1000 µF (10V ou 16V)** directement entre les broches `5V` et `GND` de l'ESP32-CAM pour éviter les redémarrages intempestifs ("Brownout detector was triggered").

---

## 2. Programmation et Flash du Firmware

### Option A : Avec PlatformIO (Recommandé)
Le projet complet est configuré dans le dossier `firmware-esp32cam/` :
1. Ouvrez VS Code avec l'extension **PlatformIO IDE**.
2. Ouvrez le dossier `firmware-esp32cam`.
3. Éditez `include/config.h` pour renseigner :
   - `WIFI_SSID` et `WIFI_PASSWORD`
   - `BACKEND_HOST` (l'adresse IP du serveur backend)
   - `DEVICE_TOKEN` (le jeton d'authentification du module)
4. Branchez le module FTDI :
   - FTDI `TX` ──► ESP32 `U0R (RX)`
   - FTDI `RX` ──► ESP32 `U0T (TX)`
   - FTDI `GND` ──► ESP32 `GND`
   - Reliez **GPIO 0** à **GND** avec un cavalier (jumper).
   - Appuyez sur le bouton **Reset (RST)** de l'ESP32.
5. Cliquez sur **Upload** dans PlatformIO.
6. Une fois le téléversement terminé :
   - Débranchez le cavalier GPIO 0 ──► GND.
   - Appuyez à nouveau sur **Reset (RST)**.
   - Ouvrez le Serial Monitor (115200 bauds).

### Option B : Avec l'IDE Arduino
Le code prêt à l'emploi se trouve dans :
`arduino-ide-sketch/el_ghayeb_esp32_cam.ino`
1. Installez les bibliothèques requises via le gestionnaire de bibliothèques Arduino :
   - `ArduinoJson` (Benoit Blanchon)
   - `WebSockets` (Markus Sattler)
   - `Adafruit NeoPixel`
   - `ESP32Servo`
2. Paramètres de la carte dans le menu Outils :
   - **Type de carte :** *AI Thinker ESP32-CAM*
   - **PSRAM :** *Enabled* (Indispensable pour la résolution QSXGA / UXGA)
   - **Partition Scheme :** *Huge APP (3MB No OTA)*
3. Téléversez en mode programmation (GPIO 0 relié à GND).

---

## 3. Machine à États du Nœud Capteur

Architecture de la machine à états :

```mermaid
stateDiagram-v2
    [*] --> DEMARRAGE : Allumage
    DEMARRAGE --> WIFI : Initialisation Caméra + Anneau
    WIFI --> WEBSOCKET : Wi-Fi connecté
    WEBSOCKET --> ATTENTE : Handshake {"type":"hello"}
    
    ATTENTE --> ATTENTE : Heartbeat ping toutes les 30s
    
    ATTENTE --> COMPTE_A_REBOURS : Ordre {"cmd":"capture"}
    COMPTE_A_REBOURS --> BALAYAGE_ET_ENVOI : Fin compte 3-2-1
    BALAYAGE_ET_ENVOI --> ATTENTE : {"type":"capture_done"} + Recentrage servo
```

### Signification des Couleurs de l'Anneau WS2812 :
- **Orange clignotant / pulsant :** Démarrage & initialisation matérielle.
- **Bleu en rotation :** Connexion au Wi-Fi & WebSocket en cours.
- **Vert doux (breathing) :** Prêt et en attente (Idle), connecté au backend.
- **Bleu ➔ Orange ➔ Blanc (3..2..1) :** Compte à rebours avant la prise de photo.
- **Blanc vif continu :** Capture des 3 photos (Flash d'appoint).
- **Rouge clignotant :** Erreur matérielle (Caméra déconnectée ou échec Wi-Fi).

---

## 4. Protocole d'Échange ESP32 ⇄ Backend

Conformément au fichier `docs/device-protocol.md` du backend :

1. **Connexion WebSocket :**
   `ws://<IP_SERVEUR>:3000/ws/device?token=<TOKEN>`
2. **Message Hello (envoyé dès la connexion) :**
   ```json
   {
     "type": "hello",
     "firmware": "1.0.0",
     "camera": "OV5640",
     "resolution": "2592x1944",
     "hostname": "esp32cam-s12",
     "servo": true
   }
   ```
3. **Heartbeat (toutes les 30 secondes) :**
   ```json
   {
     "type": "ping",
     "rssi": -58,
     "heap": 142100,
     "uptime": 120
   }
   ```
4. **Réception de l'ordre d'appel :**
   ```json
   {
     "cmd": "capture",
     "requestId": "uuid-xxx",
     "mode": "attendance",
     "shots": 3,
     "pan": [-40, 0, 40],
     "countdown": 3
   }
   ```
5. **Envoi pour chaque cliché (3 photos) :**
   - D'abord le message texte :
     `{"type":"frame","requestId":"uuid-xxx","seq":0,"position":-40}`
   - Immédiatement suivi par la trame binaire JPEG (`webSocket.sendBIN(buf, len)`).
6. **Fin du cycle :**
   `{"type":"capture_done","requestId":"uuid-xxx"}`

---

## 5. Boîtier et Montage Mécanique

Spécifications physiques et mécaniques :
- **Dimensions extérieures :** $90 \times 60 \times 45\text{ mm}$.
- **Positionnement :** Au-dessus du tableau central à **2,40 m de hauteur**.
- **Fixation du servo :** Le servomoteur SG90 sert de pivot vertical pour balayer la salle.
- **Champ de vue total :** $3 \times 66^\circ \approx 146^\circ$, couvrant toute la classe jusqu'à 8 mètres de profondeur.
