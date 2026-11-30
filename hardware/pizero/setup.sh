#!/bin/bash
# ==============================================================================
# El Ghayeb - Setup Script for Raspberry Pi Zero W v1.1 + Camera v1.3 (OV5647)
# ==============================================================================

set -e

echo "==========================================================="
echo " Installing El Ghayeb Camera Node on Raspberry Pi Zero W   "
echo "==========================================================="

sudo apt update
sudo apt install -y python3-pip python3-venv python3-gpiozero python3-websockets python3-picamera2 libcamera-apps

# Create virtual environment if needed or install dependencies
VENV_DIR="$HOME/elghayeb-venv"
if [ ! -d "$VENV_DIR" ]; then
    echo "Creating Python virtual environment in $VENV_DIR..."
    python3 -m venv --system-site-packages "$VENV_DIR"
fi

"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install -r requirements.txt

echo "Creating systemd background service..."
SERVICE_FILE="/etc/systemd/system/elghayeb-camera.service"
CURRENT_DIR=$(pwd)
CURRENT_USER=$(whoami)

sudo bash -c "cat > $SERVICE_FILE" <<EOF
[Unit]
Description=El Ghayeb Pi Zero Camera Node Service
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$CURRENT_USER
WorkingDirectory=$CURRENT_DIR
ExecStart=$VENV_DIR/bin/python3 main.py
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
echo "Service created at $SERVICE_FILE"
echo ""
echo "Installation complete!"
echo "To test run manually: $VENV_DIR/bin/python3 main.py"
echo "To enable on startup: sudo systemctl enable --now elghayeb-camera"
