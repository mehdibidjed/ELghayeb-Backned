param(
    [string]$TargetIp = ""
)

Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host "  EL GHAYEB - 1-Click Deployment to Raspberry Pi Zero W v1.1" -ForegroundColor Cyan
Write-Host "  Camera Module v1.3 (OV5647 5MP) + SG90 Servo + WS2812 Ring" -ForegroundColor Cyan
Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host ""

if ([string]::IsNullOrWhiteSpace($TargetIp)) {
    $TargetIp = Read-Host "Enter Raspberry Pi Zero IP address (e.g. 192.168.1.55 or raspberrypi.local)"
}

if ([string]::IsNullOrWhiteSpace($TargetIp)) {
    Write-Host "[ERROR] No IP address provided. Exiting." -ForegroundColor Red
    exit 1
}

Write-Host "`n[1/3] Testing connection to $TargetIp..." -ForegroundColor Yellow
$pingOk = Test-Connection -ComputerName $TargetIp -Count 2 -Quiet
if ($pingOk) {
    Write-Host "[OK] Device is reachable on the local network!" -ForegroundColor Green
} else {
    Write-Host "[WARNING] Device ping did not reply, trying SSH anyway..." -ForegroundColor Yellow
}

$localFolder = Join-Path $PSScriptRoot "standalone-pizero"
Write-Host "`n[2/3] Uploading standalone package to pi@$TargetIp`:~/elghayeb-standalone..." -ForegroundColor Yellow
scp -r "$localFolder" "pi@${TargetIp}:~/elghayeb-standalone"

if ($LASTEXITCODE -ne 0) {
    Write-Host "`n[ERROR] SCP file transfer failed." -ForegroundColor Red
    Write-Host "Please verify SSH is active on your Pi Zero (sudo raspi-config -> Interface Options -> SSH)" -ForegroundColor Yellow
    exit 1
}

Write-Host "`n[3/3] Executing automated installation on Pi Zero..." -ForegroundColor Yellow
ssh "pi@${TargetIp}" "cd ~/elghayeb-standalone && chmod +x setup_pizero.sh && ./setup_pizero.sh"

Write-Host "`n=====================================================================" -ForegroundColor Green
Write-Host "  SUCCESS! El Ghayeb Standalone is active on your Pi Zero W!" -ForegroundColor Green
Write-Host "  Open your browser at:" -ForegroundColor White
Write-Host "  http://${TargetIp}:5000" -ForegroundColor Cyan
Write-Host "=====================================================================" -ForegroundColor Green
