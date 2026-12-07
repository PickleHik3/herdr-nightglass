# nightglass-emu: scrcpy's video socket -> H.264 Annex-B on stdout, with an access unit delimiter after each frame.
#   python3 annexb.py <port>   connect to 127.0.0.1:<port> (an `adb forward` to the scrcpy server)
#   python3 annexb.py -        read the same bytes from stdin (tests)
# ffmpeg's h264 parser ends a frame only when the next one starts, and the screen sends a frame only when it changes,
# so without the delimiter the last frame of every change would wait for the next change. scrcpy sends each frame as
# one packet with its size in front (send_frame_meta=true), so the delimiter goes exactly where the frame ends, however
# the bytes are split up or delayed on the way. A packet is written only once it is whole, so a session cut short
# never leaves half a frame for ffmpeg.
# Protocol of scrcpy 4.0 and later (read for v5.0.1: doc/develop.md, app/src/demuxer.c, server .../device/Streamer.java
# and DesktopConnection.java; v4.0's demuxer.c has the same session header, v3.3.4's has not), forward tunnel, video:
#   1 dummy byte (0), 64 bytes device name, 4 bytes codec id (big-endian; "h264" = 0x68323634; 0 or 1 = no video),
#   then 12-byte headers: u64 big-endian (bit 63 session, bit 62 config, bit 61 key frame, low bits pts) and
#   u32 big-endian payload size. A session header (bit 63: a new capture size) has no payload. A config packet
#   (SPS/PPS) belongs to the frame after it, so it gets no delimiter. (scrcpy 3.x and older send the size right after
#   the codec id and use bit 63 for config: scrcpy.sh never runs those.)
# Time limits:
#   - the handshake, up to the first whole frame: NG_HANDSHAKE_S (20 s); a stall there is a failure;
#   - a session: NG_SESSION_S (180 s, like screenrecord's 3 minutes). Then it ends cleanly, between packets, and
#     scrcpy.sh removes the server and the forward; stream.sh starts the next session. This bound is what ends a
#     session whose ssh link dropped while the screen was still: nothing is written then, so nothing notices.
# Exit: 0 when the stream ends (or the session time is up) after a whole frame went out; 3 when it ended, stalled or
# failed before that (stream.sh counts every such exit as a failure, however long it took); 2 for another codec.
import os
import select
import signal
import socket
import sys
import time

AUD = b"\x00\x00\x00\x01\x09\xf0"
H264 = 0x68323634
out = sys.stdout.buffer
t0 = time.monotonic()
HANDSHAKE_END = t0 + float(os.environ.get("NG_HANDSHAKE_S") or 20)
SESSION_END = t0 + float(os.environ.get("NG_SESSION_S") or 180)
began = False  # a whole frame went out


def end():
    out.flush()
    sys.exit(0 if began else 3)


def deadline():
    return SESSION_END if began else min(HANDSHAKE_END, SESSION_END)


# The deadline holds while writing too: a reader that stops draining stdout without closing it (a stalled ssh
# channel) would block a write past it. SIGALRM at the deadline ends the process at once, wherever it is.
def arm():
    signal.setitimer(signal.ITIMER_REAL, max(0.01, deadline() - time.monotonic()))


signal.signal(signal.SIGALRM, lambda *_: os._exit(0 if began else 3))
arm()


def connect(port):
    # Through `adb forward` the connection succeeds at once, but reads nothing until the server listens: retry.
    while True:
        s = None
        try:
            s = socket.create_connection(("127.0.0.1", port), timeout=max(0.1, deadline() - time.monotonic()))
            s.settimeout(max(0.1, deadline() - time.monotonic()))
            if s.recv(1):  # the dummy byte
                s.settimeout(None)
                return s
        except OSError:
            pass
        if s is not None:
            s.close()
        if time.monotonic() > deadline():
            end()
        time.sleep(0.1)


def main():
    global began
    arg = sys.argv[1] if len(sys.argv) > 1 else "-"
    if arg == "-":
        fd = 0
        sock = None
    else:
        sock = connect(int(arg))
        fd = sock.fileno()

    def exact(n):
        b = bytearray()
        while len(b) < n:
            t = deadline() - time.monotonic()
            if t <= 0 or not select.select([fd], [], [], t)[0]:
                end()  # time is up
            c = os.read(fd, min(n - len(b), 1 << 16))
            if not c:
                end()
            b += c
        return b

    if sock is None:
        exact(1)  # the dummy byte (connect() read it from the socket)
    exact(64)  # device name
    codec = int.from_bytes(exact(4), "big")
    if codec != H264:
        sys.exit(3 if codec in (0, 1) else 2)
    while True:
        h = exact(12)
        if h[0] & 0x80:  # session: no payload
            continue
        config = bool(h[0] & 0x40)
        data = exact(int.from_bytes(h[8:12], "big"))
        out.write(data)
        if not config:
            out.write(AUD)
        out.flush()
        if not config and not began:
            began = True
            arm()  # from the handshake's deadline to the session's


try:
    main()
except (BrokenPipeError, KeyboardInterrupt):
    sys.exit(0)
