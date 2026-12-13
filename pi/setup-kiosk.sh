#!/usr/bin/env bash
# Turn a Raspberry Pi (Raspberry Pi OS with desktop) into a Cally wall display.
#
#   curl -fsSL https://raw.githubusercontent.com/viberific/cally/HEAD/pi/setup-kiosk.sh | bash -s -- http://umbrel.local:3838
#
# or copy this file to the Pi and run:  bash setup-kiosk.sh http://umbrel.local:3838
#
# What it does:
#   - installs Chromium if needed
#   - sets the Pi to log in to the desktop automatically
#   - turns off screen blanking (Cally's photo frame takes over instead)
#   - starts Chromium full-screen on Cally at every boot, waiting for the server first
# Run it as your normal user (not root). Re-run any time to change the URL.
set -euo pipefail

URL="${1:-http://umbrel.local:3838}"

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as your normal user (it uses sudo where needed), not as root." >&2
  exit 1
fi

echo "==> Setting up Cally kiosk for ${URL}"

# --- Chromium -----------------------------------------------------------
if command -v chromium-browser >/dev/null 2>&1; then
  BROWSER=chromium-browser
elif command -v chromium >/dev/null 2>&1; then
  BROWSER=chromium
else
  echo "==> Installing Chromium"
  sudo apt-get update
  sudo apt-get install -y chromium-browser || sudo apt-get install -y chromium
  BROWSER=$(command -v chromium-browser || command -v chromium)
fi
BROWSER=$(command -v "$BROWSER")

# --- Desktop autologin + no screen blanking -------------------------------
if command -v raspi-config >/dev/null 2>&1; then
  echo "==> Enabling desktop autologin and disabling screen blanking"
  sudo raspi-config nonint do_boot_behaviour B4 || true
  sudo raspi-config nonint do_blanking 1 || true
fi

# --- Launcher -----------------------------------------------------------
mkdir -p "$HOME/.local/bin" "$HOME/.config/autostart"
LAUNCHER="$HOME/.local/bin/cally-kiosk"
cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
# Started at login. Waits for the Cally server, then opens it full-screen.
URL="${URL}"
PROFILE="\$HOME/.cally-kiosk-profile"

# Only one copy, even if several autostart mechanisms fire. Chromium inherits
# the lock through exec, so it is held for as long as the kiosk is running.
exec 9>"\$PROFILE.lock"
flock -n 9 || exit 0

# Wait (up to ~5 min) for the server, e.g. while Wi-Fi or the Umbrel is still booting.
for i in \$(seq 1 150); do
  curl -fs -o /dev/null --max-time 2 "\$URL/api/health" && break
  sleep 2
done

# Pretend the last session exited cleanly so Chromium never shows a "restore pages" bar.
PREFS="\$PROFILE/Default/Preferences"
[ -f "\$PREFS" ] && sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "\$PREFS"

exec "${BROWSER}" \\
  --user-data-dir="\$PROFILE" \\
  --kiosk "\$URL" \\
  --noerrdialogs --disable-infobars --no-first-run \\
  --disable-session-crashed-bubble --disable-features=Translate,TranslateUI \\
  --check-for-update-interval=31536000 --password-store=basic \\
  --overscroll-history-navigation=0 --disable-pinch \\
  --ozone-platform-hint=auto
EOF
chmod +x "$LAUNCHER"

# --- Autostart (covers labwc, Wayfire and X11 desktops) -------------------
cat > "$HOME/.config/autostart/cally-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Cally kiosk
Exec=${LAUNCHER}
X-GNOME-Autostart-enabled=true
EOF

# labwc (Raspberry Pi OS Bookworm, late 2024 onward)
mkdir -p "$HOME/.config/labwc"
touch "$HOME/.config/labwc/autostart"
grep -q cally-kiosk "$HOME/.config/labwc/autostart" || echo "${LAUNCHER} &" >> "$HOME/.config/labwc/autostart"

# Wayfire (Raspberry Pi OS Bookworm, 2023–2024)
if [ -f "$HOME/.config/wayfire.ini" ] || [ -f /etc/wayfire/defaults.ini ]; then
  touch "$HOME/.config/wayfire.ini"
  if ! grep -q cally-kiosk "$HOME/.config/wayfire.ini"; then
    if grep -q '^\[autostart\]' "$HOME/.config/wayfire.ini"; then
      sed -i "/^\[autostart\]/a cally = ${LAUNCHER}" "$HOME/.config/wayfire.ini"
    else
      printf '\n[autostart]\ncally = %s\n' "${LAUNCHER}" >> "$HOME/.config/wayfire.ini"
    fi
  fi
fi

echo
echo "Done. Reboot to start the wall display:  sudo reboot"
echo "To test right now:                       ${LAUNCHER} &"
echo "To leave kiosk mode:                     press Alt+F4 (with a keyboard), or: pkill -f cally-kiosk-profile"
