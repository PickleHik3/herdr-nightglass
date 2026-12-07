# nightglass-emu: passes adb's h264 through, and adds an access unit delimiter whenever the stream goes quiet for 40 ms.
# ffmpeg's h264 parser ends a frame only when the next one starts, and screenrecord sends a frame only when the screen
# changes, so without this the last frame of every change would wait for the next change. Used by stream.sh.
import os
import select

AUD = b"\x00\x00\x00\x01\x09\xf0"
pending = False
while True:
    ready, _, _ = select.select([0], [], [], 0.04)
    if ready:
        chunk = os.read(0, 1 << 16)
        if not chunk:
            break
        os.write(1, chunk)
        pending = True
    elif pending:
        os.write(1, AUD)
        pending = False
