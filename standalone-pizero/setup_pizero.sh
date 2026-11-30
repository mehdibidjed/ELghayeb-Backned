#!/bin/bash
# ==============================================================================
# El Ghayeb — 1-Click Installer for Standalone Pi Zero W v1.1
# ==============================================================================

set -e

echo "Installing El Ghayeb Standalone on Raspberry Pi Zero W..."
sudo apt update
sudo apt install -y python3-pip python3-flask python3-gpiozero python3-psutil

# Install camera packages (supports both Bookworm and Bullseye/Legacy)
sudo apt install -y python3-picamera2 libcamera-apps 2>/dev/null || sudo apt install -y python3-picamera 2>/dev/null || true

# Install WS2812 Neopixel driver
pip3 install rpi-ws281x --break-system-packages 2>/dev/null || pip3 install rpi-ws281x 2>/dev/null || true

# Create systemd service for auto-boot
SERVICE_FILE="/etc/systemd/system/elghayeb-standalone.service"
CURRENT_DIR=$(pwd)
CURRENT_USER=$(whoami)

sudo bash -c "cat > $SERVICE_FILE" <<EOF
[Unit]
Description=El Ghayeb Standalone Local Service for Pi Zero
After=network.target

[Service]
Type=simple
User=$CURRENT_USER
WorkingDirectory=$CURRENT_DIR
ExecStart=/usr/bin/python3 standalone_app.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now elghayeb-standalone

echo ""
echo "================================================================="
echo " Installation Complete!"
echo " The Standalone server is running!"
echo " Open your browser at: http://$(hostname -I | cut -d' ' -f1):5000"
echo "================================================================="
