@echo off
chcp 65001 >nul
echo =====================================================================
echo   EL GHAYEB - 1-Click Deployment to Raspberry Pi Zero W v1.1
echo   Camera Module v1.3 (OV5647 5MP) + SG90 Servo + WS2812 Ring
echo =====================================================================
echo.

set TARGET_IP=%1
if "%TARGET_IP%"=="" (
    set /p TARGET_IP="Enter Raspberry Pi Zero IP address (e.g., 192.168.1.55 or raspberrypi.local): "
)

if "%TARGET_IP%"=="" (
    echo [ERROR] No IP address provided. Exiting.
    pause
    exit /b 1
)

echo.
echo [1/3] Testing connection to %TARGET_IP%...
ping -n 2 %TARGET_IP% >nul
if errorlevel 1 (
    echo [WARNING] Device not responding to ping, attempting SSH copy anyway...
) else (
    echo [OK] Device is reachable!
)

echo.
echo [2/3] Uploading standalone project files to pi@%TARGET_IP%:~/elghayeb-standalone...
scp -r "%~dp0standalone-pizero" pi@%TARGET_IP%:~/elghayeb-standalone
if errorlevel 1 (
    echo.
    echo [ERROR] Failed to copy files via SCP.
    echo Please verify:
    echo  1. The Pi Zero is powered on and connected to the same Wi-Fi.
    echo  2. SSH is enabled on the Pi Zero (sudo raspi-config -^> Interface Options -^> SSH).
    echo  3. User is 'pi' (or change user in the batch file).
    pause
    exit /b 1
)

echo.
echo [3/3] Running automated setup on Pi Zero...
ssh pi@%TARGET_IP% "cd ~/elghayeb-standalone && chmod +x setup_pizero.sh && ./setup_pizero.sh"

echo.
echo =====================================================================
echo  SUCCESS! El Ghayeb Standalone is now running on your Pi Zero!
echo.
echo  Open your web browser at:
echo  http://%TARGET_IP%:5000
echo =====================================================================
echo.
pause
