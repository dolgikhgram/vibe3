#!/bin/sh
# Start virtual display in background, then launch Node
Xvfb :99 -screen 0 1280x800x24 -ac &
export DISPLAY=:99
sleep 0.5
exec node src/server.js
