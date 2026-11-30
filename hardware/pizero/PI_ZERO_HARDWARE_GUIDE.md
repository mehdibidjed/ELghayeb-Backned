# El Ghayeb — Guide Matériel & Déploiement Raspberry Pi Zero W v1.1
**Caméra Officielle v1.3 (OmniVision OV5647 5 MP)**

Ce guide explique la mise en place matérielle et logicielle du nœud capteur basé sur **Raspberry Pi Zero W v1.1** et la caméra **v1.3 (OV5647)** pour le projet **El Ghayeb**.

---

## 1. Caractéristiques & Particularités Matérielles

- **Processeur :** BCM2835 (ARMv6 mono-cœur à 1 GHz), 512 Mo RAM.
- **Connectivité :** Wi-Fi 2.4 GHz 802.11 b/g/n intégré.
- **Port Caméra CSI :** Le Pi Zero utilise un connecteur **CSI miniature (0,5 mm de pas)**. 
  > [!IMPORTANT]
  > Il est nécessaire d'utiliser la **nappe souple spécifique Pi Zero** (plus étroite à l'extrémité Pi Zero que sur les Raspberry Pi 3/4). Les contacts métalliques doivent faire face vers le circuit imprimé (vers le bas).
- **Capteur Caméra v1.3 :** OmniVision OV5647 5 Megapixels ($2592 \times 1944$ px), angle de vue natif $66^\circ$.

---

## 2. Brochage du Connecteur GPIO 40 Broches (Wiring Pinout)

Le schéma ci-dessous utilise la numérotation BCM (identique à la planche technique du projet) :

| Composant | Broche BCM | N° Broche Physique | Description |
| :--- | :--- | :--- | :--- |
| **Alimentation 5V** | — | **Broche 2 ou 4** | Relier à l'alimentation 5V (USB ou bloc externe) |
| **Masse (GND)** | — | **Broche 6 ou 14** | Masse commune impérative |
| **Servo SG90 (Signal)** | **GPIO 14** | **Broche 8** (UART TX) | Signal PWM pour balayage $-40^\circ / 0^\circ / +40^\circ$ |
| **Anneau 12 WS2812 (DIN)**| **GPIO 18** | **Broche 12** (PWM0) | Signal de données Neopixel (ou GPIO 10 Broche 19 SPI) |
| **LED Flash d'appoint** | **GPIO 4** | **Broche 7** (GPCLK0) | Commande transistor pour LED blanche |

```
Raspberry Pi Zero 40-Pin Header
            3V3  (1)  (2)  5V  ────────► VCC Servo & WS2812
          GPIO2  (3)  (4)  5V
          GPIO3  (5)  (6)  GND ───────► GND Commun
LED Flash GPIO4  (7)  (8)  GPIO14 ────► Signal Servo SG90 (Orange)
            GND  (9)  (10) GPIO15
         GPIO17 (11)  (12) GPIO18 ────► DIN Anneau WS2812
```

---

## 3. Activation de la Caméra sur Raspberry Pi OS

Selon la version de Raspberry Pi OS installée sur votre carte microSD :

### Cas A : Raspberry Pi OS Bullseye / Bookworm (Recommandé)
Le nouveau sous-système **libcamera** / **picamera2** est activé par défaut.
Vérifiez la détection de la caméra avec la commande :
```bash
rpicam-still --list-cameras
# ou
libcamera-still --list-cameras
```
Vous devez voir : `OV5647 (5.00 MP)`.

### Cas B : Raspberry Pi OS Legacy (Buster / Bullseye Legacy)
1. Ouvrez l'outil de configuration :
   ```bash
   sudo raspi-config
   ```
2. Allez dans **Interface Options** ➔ **Camera** ➔ Activez (**Yes**).
3. Redémarrez le Pi : `sudo reboot`.

---

## 4. Installation et Lancement du Code Local

Le code source complet pour le Pi Zero est prêt dans :
`el-ghayeb-pizero/`

### Étape 1 : Copie des fichiers sur le Pi Zero
Depuis votre PC de développement, copiez le dossier sur votre Pi :
```bash
scp -r ./hardware/pizero pi@<IP_PI_ZERO>:~/el-ghayeb-pizero
```

### Étape 2 : Configuration (`config.py`)
Sur le Raspberry Pi Zero, modifiez le fichier `config.py` :
```python
BACKEND_HOST = "192.168.1.100"   # Adresse IP du serveur central backend
BACKEND_PORT = 3000
DEVICE_TOKEN = "dev_xxx"         # Token généré par le backend
```

### Étape 3 : Installation automatique
Exécutez le script d'installation :
```bash
cd ~/el-ghayeb-pizero
chmod +x setup.sh
./setup.sh
```

### Étape 4 : Test en direct
Lancez le nœud manuellement :
```bash
python3 main.py
```

### Étape 5 : Lancement automatique au démarrage (Service Systemd)
Pour que le capteur fonctionne de manière autonome en classe :
```bash
sudo systemctl enable --now elghayeb-camera
# Pour voir les logs en direct :
journalctl -u elghayeb-camera -f
```

---

## 5. Fonctionnement en Direct

1. Au démarrage, l'anneau LED clignote en **orange**, puis en **bleu** pendant la connexion Wi-Fi/WebSocket.
2. Dès que la connexion est établie avec le serveur backend, la LED passe au **vert doux (respiration)**.
3. Le Pi envoie son message `hello` avec la résolution $2592 \times 1944$ et son nom d'hôte.
4. Toutes les 30 secondes, il transmet un `ping` avec la température CPU, l'uptime, la RAM libre et le RSSI Wi-Fi.
5. Lorsque l'enseignant lance l'appel :
   - L'anneau LED effectue un compte à rebours 3..2..1.
   - Le servo se positionne à $-40^\circ$, $0^\circ$, $+40^\circ$.
   - Les 3 photos sont capturées en mémoire vive et envoyées en binaire au backend.
   - Le servo revient à $0^\circ$.
