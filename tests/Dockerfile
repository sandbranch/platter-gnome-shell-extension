# A headless GNOME Shell to run the packed extension in, for tests/test-shell.
ARG DISTRO=ubuntu:26.04
FROM $DISTRO
RUN apt-get update && apt-get install -y --no-install-recommends \
        gnome-shell dbus-daemon dconf-service libglib2.0-bin gjs python3 unzip \
    && rm -rf /var/lib/apt/lists/* \
    && { id 1000 >/dev/null 2>&1 || useradd -u 1000 tester; } \
    && mkdir -p -m 1777 /tmp/.X11-unix
