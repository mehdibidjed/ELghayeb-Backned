# El Ghayeb — Guide Complet Raspberry Pi Zero W v1.1 + Caméra Rev 1.3
*(Édition 100% Autonome & Locale — Standalone All-In-One)*

Ce guide détaille le montage matériel, l'installation automatique et l'exécution locale de la solution **El Ghayeb** sur **Raspberry Pi Zero W v1.1** avec le module caméra officiel **v1.3 (OV5647 5 MP)**.

---

## 1. Schéma de Câblage Matériel (Wiring Pinout)

Le Raspberry Pi Zero W dispose d'un connecteur GPIO à 40 broches. Voici le brochage exact :

| Composant | Broche BCM | N° Broche Physique | Description |
| :--- | :--- | :--- | :--- |
| **Alimentation 5V** | — | **Broche 2 ou 4** | Alimentation 5V du Servo et de l'Anneau LED |
| **Masse (GND)** | — | **Broche 6 ou 14** | Masse commune impérative |
| **Servo SG90 (Signal)** | **GPIO 14** | **Broche 8** (UART TX) | Commande PWM pour le balayage $-40^\circ / 0^\circ / +40^\circ$ |
| **Anneau 12 WS2812 (DIN)** | **GPIO 18** | **Broche 12** (PWM0) | Signal de données Neopixel (compte à rebours 3..2..1) |
| **LED Flash d'appoint** | **GPIO 4** | **Broche 7** (GPCLK0) | Commande d'éclairage pour faible luminosité |

```text
Raspberry Pi Zero 40-Pin Header :
            3V3  (1)  (2)  5V  ────────► VCC Servo & WS2812 (Rouge)
          GPIO2  (3)  (4)  5V
          GPIO3  (5)  (6)  GND ───────► GND Commun (Noir / Marron)
LED Flash GPIO4  (7)  (8)  GPIO14 ────► Signal PWM Servo SG90 (Orange)
            GND  (9)  (10) GPIO15
         GPIO17 (11)  (12) GPIO18 ────► Signal DIN Anneau WS2812
```

> [!IMPORTANT]
> **Branchement de la Caméra v1.3 :**
> Le Pi Zero W utilise un connecteur **CSI miniature de 0,5 mm**. Utilisez la nappe spécifique Pi Zero (plus étroite d'un côté). Insérez la nappe avec les **contacts métalliques orientés vers la carte (vers le bas)** et le renfort bleu vers l'extérieur.

---

## 2. Déploiement en 1 Clic depuis Windows

Un script d'automatisation clé en main est fourni à la racine du projet :

1. Branchez votre Pi Zero sur le même réseau Wi-Fi que votre ordinateur.
2. Double-cliquez sur `deploy_to_pizero.bat` (ou lancez `.\deploy_to_pizero.ps1` dans PowerShell).
3. Entrez l'adresse IP de votre Pi Zero (ex: `192.168.1.55` ou `raspberrypi.local`).
4. Le script transfère automatiquement tous les fichiers, installe les dépendances et démarre le service Systemd.

---

## 3. Déploiement Manuel sur le Raspberry Pi Zero

Si vous préférez exécuter les commandes manuellement :

```bash
# 1. Copier le dossier vers le Pi Zero
scp -r ./standalone-pizero pi@<IP_PI_ZERO>:~/elghayeb-standalone

# 2. Se connecter en SSH
ssh pi@<IP_PI_ZERO>

# 3. Lancer l'installateur automatique
cd ~/elghayeb-standalone
chmod +x setup_pizero.sh
./setup_pizero.sh
```

---

## 4. Accès à la Plateforme & Fonctionnalités

Ouvrez votre navigateur web préféré (sur PC, tablette ou smartphone) :
```text
http://<IP_PI_ZERO>:5000
# ou
http://raspberrypi.local:5000
```

### Fonctionnalités de la Plateforme Locale :
- **▶ Lancer l'appel :** Déclenche le compte à rebours lumineux 3..2..1, fait pivoter le servomoteur aux 3 angles ($-40^\circ, 0^\circ, +40^\circ$) et capture les clichés avec la caméra v1.3.
- **Tableau d'appel interactif :** Affiche la liste des 30 étudiants avec leur statut (Présent, Absent, À vérifier) et score de confiance.
- **Correction manuelle immédiate :** Cliquez sur *corriger* pour modifier l'état de présence d'un étudiant.
- **Suivi comportemental :** Activez le bouton bascule pour afficher le graphique d'attention en temps réel.
- **Contrôle direct de la caméra :** Boutons manuels pour orienter le servo, tester le flash LED et afficher l'aperçu instantané.
- **Télémétrie en temps réel :** Surveillance de la température CPU, de la RAM et de la résolution $2592 \times 1944$.

---

## 5. Dépannage & Commandes Utiles

- **Vérifier l'état du service en arrière-plan :**
  ```bash
  sudo systemctl status elghayeb-standalone
  ```
- **Voir les logs d'exécution en direct :**
  ```bash
  journalctl -u elghayeb-standalone -f
  ```
- **Redémarrer le serveur local :**
  ```bash
  sudo systemctl restart elghayeb-standalone
  ```
- **Tester la détection de la caméra :**
  ```bash
  rpicam-still --list-cameras
  # Doit afficher : OV5647 (5.00 MP)
  ```
