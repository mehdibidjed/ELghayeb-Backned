#pragma once

#include <Arduino.h>

void scanInit();
void scanSetAngle(int logicalAngle); // Logical angle: e.g. -40 (Left), 0 (Center), +40 (Right)
void scanCenter();                   // Return to 0 (logical) / 90 (physical)
