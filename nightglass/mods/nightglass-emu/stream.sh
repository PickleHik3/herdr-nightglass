#!/bin/sh
# nightglass-emu: one device's live screen as numbered JPEGs, for the dock (main.js) to show.
#   stream.sh <dir> <serial> <ssh host, or - for this machine> <adb> <WxH>
# Started detached (setsid) by the dock, which stops it by killing its process group. It also stops by itself when
# <dir>/alive has not been touched for 15 s (the dock went without stopping it).
# adb screenrecord sends h264 (and stops after 3 minutes, so it runs in a loop); ffmpeg writes each frame as
# <dir>/f-<n>.jpg, atomically; the loop below writes the newest <n> to <dir>/latest and keeps the last 5 frames.
# The dock's folder is hidden (.frames): the app reloads a mod when a file in it is saved, but not a hidden one.
dir=$1 serial=$2 via=$3 adb=$4 size=$5
[ -n "$size" ] || exit 2
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dir" && cd "$dir" || exit 1
rm -f f-*.jpg f-*.jpg.tmp latest .latest
echo $$ > pid
: > alive
# Folders of streams that ended without cleaning up (a crash): nothing has touched their `alive` for a minute.
now=$(date +%s)
for o in ../*/; do
  a=$(stat -c %Y "$o/alive" 2>/dev/null || stat -c %Y "$o" 2>/dev/null || echo "$now")
  [ $((now - a)) -gt 60 ] && rm -rf "$o"
done

stop() {
  trap '' TERM
  trap - EXIT INT
  kill 0 2>/dev/null
  wait # ffmpeg may write one last frame as it goes
  cd / && rm -rf "$dir"
  exit 0
}
trap stop EXIT INT TERM HUP

rec() {
  if [ "$via" = - ]; then
    "$adb" -s "$serial" exec-out screenrecord --output-format=h264 --size "$size" --bit-rate 3000000 - </dev/null
  else
    ssh -o BatchMode=yes -o ConnectTimeout=5 "$via" "$adb -s $serial exec-out screenrecord --output-format=h264 --size $size --bit-rate 3000000 -" </dev/null
  fi
}
# flush.py ends each frame as soon as it has arrived (see there); without python3 a frame shows when the next one comes.
if command -v python3 >/dev/null 2>&1; then flush() { python3 -u "$here/flush.py"; }; else flush() { cat; }; fi
# Decode on one thread, low delay, with no probing: frame threads, reordering and probing each hold frames back.
( while :; do rec; sleep 0.5; done ) 2>/dev/null | flush |
  ffmpeg -nostdin -loglevel fatal -threads 1 -flags low_delay -probesize 32 -analyzeduration 0 -f h264 -i - \
    -pix_fmt yuvj420p -q:v 6 -atomic_writing 1 f-%d.jpg 2>ffmpeg.log &

n=0 gone=1 i=0
while :; do
  m=$n
  while [ -e "f-$((m + 1)).jpg" ]; do m=$((m + 1)); done
  if [ "$m" -ne "$n" ]; then
    echo "$m" > .latest && mv -f .latest latest
    while [ "$gone" -le $((m - 5)) ]; do rm -f "f-$gone.jpg"; gone=$((gone + 1)); done
    n=$m
  fi
  i=$((i + 1))
  if [ $((i % 50)) = 0 ]; then
    a=$(stat -c %Y alive 2>/dev/null || echo 0)
    [ $(($(date +%s) - a)) -gt 15 ] && exit 0
  fi
  sleep 0.03
done
