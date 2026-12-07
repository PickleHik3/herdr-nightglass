# nightglass-emu: scrcpy's video socket -> H.264 Annex-B on stdout, with an access unit delimiter after each frame.
#   python3 annexb.py <port>   connect to 127.0.0.1:<port> (an `adb forward` to the scrcpy server)
#   python3 annexb.py -        read the same bytes from stdin (tests)
# ffmpeg's h264 parser ends a frame only when the next one starts, and the screen sends a frame only when it changes,
# so without the delimiter the last frame of every change would wait for the next change. scrcpy sends each frame as
# one packet with its size in front (send_frame_meta=true), so the delimiter goes exactly where the frame ends, however
# the bytes are split up or delayed on the way.
# Protocol of scrcpy 2.x-5.x (doc/develop.md, app/src/demuxer.c, server .../device/Streamer.java and
# DesktopConnection.java), forward tunnel, video only:
#   1 dummy byte (0), 64 bytes device name, 4 bytes codec id (big-endian; "h264" = 0x68323634; 0 or 1 = no video),
#   then 12-byte headers: u64 big-endian (bit 63 session, bit 62 config, bit 61 key frame, low bits pts) and
#   u32 big-endian payload size. A session header (bit 63: a new capture size) has no payload. A config packet
#   (SPS/PPS) belongs to the frame after it, so it gets no delimiter.
# Exit: 0 when the stream ends after it began, 3 when it ended or failed before the codec id, 2 for another codec.
import os
import socket
import sys
import time

AUD = b"\x00\x00\x00\x01\x09\xf0"
H264 = 0x68323634
out = sys.stdout.buffer


def connect(port):
    # Through `adb forward` the connection succeeds at once, but reads nothing until the server listens: retry.
    end = time.monotonic() + 20
    while True:
        s = None
        try:
            s = socket.create_connection(("127.0.0.1", port), timeout=5)
            s.settimeout(None)
            if s.recv(1):  # the dummy byte
                return s
        except OSError:
            pass
        if s is not None:
            s.close()
        if time.monotonic() > end:
            sys.exit(3)
        time.sleep(0.1)


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else "-"
    if arg == "-":
        fd = 0
        sock = None
    else:
        sock = connect(int(arg))
        fd = sock.fileno()

    def exact(n, began):
        b = bytearray()
        while len(b) < n:
            c = os.read(fd, n - len(b))
            if not c:
                sys.exit(0 if began else 3)
            b += c
        return bytes(b)

    if sock is None:
        exact(1, False)  # the dummy byte (connect() read it from the socket)
    exact(64, False)  # device name
    codec = int.from_bytes(exact(4, False), "big")
    if codec != H264:
        sys.exit(3 if codec in (0, 1) else 2)
    while True:
        h = exact(12, True)
        if h[0] & 0x80:  # session: no payload
            continue
        config = bool(h[0] & 0x40)
        left = int.from_bytes(h[8:12], "big")
        while left:  # pass the payload on as it arrives
            c = os.read(fd, min(left, 1 << 16))
            if not c:
                sys.exit(0)
            out.write(c)
            left -= len(c)
        if not config:
            out.write(AUD)
        out.flush()


try:
    main()
except (BrokenPipeError, KeyboardInterrupt):
    sys.exit(0)
