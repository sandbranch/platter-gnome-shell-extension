# A headless GNOME Shell to run the packed extension in, for tests/test-shell.
FROM ubuntu:26.04
RUN apt-get update && apt-get install -y --no-install-recommends \
        gnome-shell dbus-daemon dconf-service libglib2.0-bin gjs python3 unzip \
    && rm -rf /var/lib/apt/lists/*
