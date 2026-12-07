#!/bin/sh
# nightglass-emu: one device's live screen as numbered JPEGs, for the dock (main.js) to show.
#   stream.sh <dir> <serial> <ssh host, or - for this machine> <adb> <WxH>
# Started detached (setsid) by the dock, which stops it by killing its process group. It also stops by itself when
# <dir>/alive has not been touched for 15 s (the dock went without stopping it).
# adb screenrecord sends h264 (and stops after 3 minutes, so it runs in a loop); ffmpeg writes each frame as
# <dir>/f-<n>.jpg, atomically; the loop below writes the newest <n> to <dir>/latest and keeps the last 5 frames.
# Heartbeat: adb screenrecord sends a frame only when the screen changes (a quiet screen sends nothing), so a frame
# counter can't tell a dead stream from a still screen. stream.sh writes the time to `hb` every second while it runs, but
# not for 15 s after a screenrecord session ended with an error within 10 s of starting (`rec.fail`: ssh unreachable, no
# device). The dock restarts a stream whose frames and `hb` have both been still for 10 s.
# The remote adb's pid is kept in ~/.ng-emu-<folder name>.pid on the lease machine and killed (only that pid) on stop.
# A remote stream's flush (flush.py) runs on the lease machine, beside adb; a local one's here.
# Linux only (setsid in the dock, GNU stat here).
# The dock's folder is hidden (.frames): the app reloads a mod when a file in it is saved, but not a hidden one.
dir=$1 serial=$2 via=$3 adb=$4 size=$5
[ -n "$size" ] || exit 2
exec </dev/null >/dev/null 2>&1 # the dock's exec returns at once, never waiting on our pipes
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dir" && cd "$dir" || exit 1
tag=${dir##*/}
: > alive
# Folders of streams that ended without cleaning up (a crash, or an `error` left for the dock): nothing has touched
# their `alive` for a minute. First, so that tries without ffmpeg don't pile up folders.
now=$(date +%s)
for o in ../*/; do
  a=$(stat -c %Y "$o/alive" 2>/dev/null || stat -c %Y "$o" 2>/dev/null || echo "$now")
  [ $((now - a)) -gt 60 ] && rm -rf "$o"
done
# ffmpeg runs on this machine (only adb runs on the lease machine). Without it: say so in `error` (the dock shows it)
# and stop; the folder stays for the dock to read.
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is not installed on this machine" > error
  exit 3
fi
rm -f error ffmpeg.done rec.fail rec.err hb f-*.jpg f-*.jpg.tmp latest .latest
echo $$ > pid

stop() {
  trap '' TERM
  trap - EXIT INT
  kill 0 2>/dev/null
  if [ "$via" != - ]; then # the remote adb (and so the device's screenrecord) goes too: that pid only, never by name
    ssh -o BatchMode=yes -o ConnectTimeout=3 "$via" "sh -c 'p=\$(cat ~/.ng-emu-$tag.pid 2>/dev/null) && kill \$p 2>/dev/null; rm -f ~/.ng-emu-$tag.pid'" </dev/null >/dev/null 2>&1 &
  fi
  wait # ffmpeg may write one last frame as it goes
  if [ -e "$dir/error" ]; then rm -f "$dir"/f-*.jpg "$dir"/latest "$dir"/.latest "$dir"/pid # the dock reads `error`
  else cd / && rm -rf "$dir"; fi
  exit 0
}
trap stop EXIT INT TERM HUP

rec() {
  if [ "$via" = - ]; then
    "$adb" -s "$serial" exec-out screenrecord --output-format=h264 --size "$size" --bit-rate 3000000 - </dev/null
  else
    # The flush runs there, beside adb, where each frame arrives whole: here, a pause of the network inside a frame
    # would put the delimiter in the middle of it (a corrupt picture until the next keyframe). flush.py goes inline
    # (base64), so nothing is installed there; without python3 there, the stream goes through as it is.
    # The pid file holds adb's pid: killing it ends the device's screenrecord, and the flush ends with it.
    ssh -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 "$via" \
      "sh -c '{ $adb -s $serial exec-out screenrecord --output-format=h264 --size $size --bit-rate 3000000 - & echo \$! > ~/.ng-emu-$tag.pid; wait; } | if command -v python3 >/dev/null 2>&1; then python3 -u -c \"\$(echo $fb64 | base64 -d)\"; else cat; fi'" </dev/null
  fi
}
# flush.py (or flush.pl) ends each frame as soon as it has arrived (see there); with neither python3 nor perl, the last
# frame of a screen change shows only when the next change starts. NG_FLUSH=python3|perl|cat picks one (for tests).
fl=${NG_FLUSH:-}
[ -n "$fl" ] || for fl in python3 perl cat; do command -v "$fl" >/dev/null 2>&1 && break; done
fb64=$(base64 -w0 "$here/flush.py")
[ "$via" = - ] || fl=cat # a remote stream is flushed on the lease machine (rec)
case $fl in
  python3) flush() { python3 -u "$here/flush.py"; } ;;
  perl) flush() { perl "$here/flush.pl"; } ;;
  *) flush() { cat; } ;;
esac
# Decode on one thread, low delay, with no probing: frame threads, reordering and probing each hold frames back.
# When ffmpeg ends (it died, or was killed), `ffmpeg.done` appears and the loop below stops everything: no ssh
# session is opened again for a stream nothing reads.
# Three quick failures of screenrecord in a row (ssh unreachable, no device): the reason goes to `error` and it all stops.
( nf=0
  while :; do
    s=$(date +%s); rec 2>>rec.err; r=$?
    if [ "$r" -ne 0 ] && [ $(($(date +%s) - s)) -lt 10 ]; then : > rec.fail; nf=$((nf + 1)); else nf=0; fi
    if [ "$nf" -ge 3 ]; then
      last=; [ -s rec.err ] && while IFS= read -r l; do [ -n "$l" ] && last=$l; done < rec.err
      echo "Screen recording failed${last:+: $last}" > error
      exit 0
    fi
    sleep 0.5
  done ) 2>/dev/null | flush |
  { ffmpeg -nostdin -loglevel fatal -threads 1 -flags low_delay -probesize 32 -analyzeduration 0 -f h264 -i - \
    -pix_fmt yuvj420p -q:v 6 -atomic_writing 1 f-%d.jpg 2>ffmpeg.log; : > ffmpeg.done; } &

n=0 gone=1 i=29
while :; do
  m=$n
  while [ -e "f-$((m + 1)).jpg" ]; do m=$((m + 1)); done
  if [ "$m" -ne "$n" ]; then
    echo "$m" > .latest && mv -f .latest latest
    while [ "$gone" -le $((m - 30)) ]; do rm -f "f-$gone.jpg"; gone=$((gone + 1)); done
    n=$m
  fi
  i=$((i + 1))
  if [ -e error ]; then exit 0; fi # screen recording failed (written above); the dock shows it
  if [ -e ffmpeg.done ]; then echo "ffmpeg stopped (see ffmpeg.log)" > error; exit 0; fi
  if [ $((i % 30)) = 0 ]; then
    t=$(date +%s); f=$(stat -c %Y rec.fail 2>/dev/null || echo 0)
    [ $((t - f)) -gt 15 ] && { echo "$t" > .hb && mv -f .hb hb; }
  fi
  if [ $((i % 50)) = 0 ]; then
    a=$(stat -c %Y alive 2>/dev/null || echo 0)
    [ $(($(date +%s) - a)) -gt 15 ] && exit 0
  fi
  sleep 0.03
done
