"""
Main Entrypoint for El Ghayeb Pi Zero Sensor Node
"""

import sys
import signal
import asyncio
import logging
from device_client import ElGhayebDevice

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] (%(name)s) %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("main")

def main():
    print("=" * 60)
    print("  EL GHAYEB - Raspberry Pi Zero W v1.1 Node")
    print("  Camera Module v1.3 (OV5647 5MP) + SG90 + WS2812")
    print("=" * 60)

    device = ElGhayebDevice()

    def handle_signal(sig, frame):
        logger.info("Shutdown signal received (%s). Exiting cleanly...", sig)
        device.close()
        sys.exit(0)

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    try:
        asyncio.run(device.run())
    except KeyboardInterrupt:
        logger.info("Terminated by user.")
    finally:
        device.close()

if __name__ == "__main__":
    main()
