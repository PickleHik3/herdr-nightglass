#!/bin/sh
# nightglass-emu: one device's live screen as numbered JPEGs, for the dock (main.js) to show.
#   stream.sh <dir> <serial> <ssh host, or - for this machine> <adb> <WxH> [<max fps>]
# <max fps>: what the caller can show. Without it a 90 Hz phone sends frames that are decoded here and never seen (30 a
# second: about half the CPU here, hardly less traffic). screenrecord has no such limit.
# Started detached (setsid) by the dock, which stops it by killing its process group. It also stops by itself when
# <dir>/alive has not been touched for 15 s (the dock went without stopping it).
# The source: scrcpy's server on the device (scrcpy.sh, with annexb.py), which sends each frame as one packet with its
# size, so a delimiter goes exactly after each frame and ffmpeg writes it at once. It needs scrcpy (the server jar and
# `scrcpy --version`) and python3 where adb runs: the lease machine, or this one for `-`. Without them: adb screenrecord as it comes, with no delimiters (there a pause inside a frame can't be told from the
# end of one), so the last frame of a screen change shows only when the next change starts. NG_SOURCE=screenrecord
# forces that (tests). Either source runs in a loop (screenrecord stops after 3 minutes).
# ffmpeg writes each frame as <dir>/f-<n>.jpg, atomically; the loop below writes the newest <n> to <dir>/latest and
# keeps the last 30 frames.
# Heartbeat: the device sends a frame only when the screen changes (a quiet screen sends nothing), so a frame counter
# can't tell a dead stream from a still screen. stream.sh writes the time to `hb` every second while it runs, but not
# for 15 s after a recording session ended with an error within 10 s of starting (`rec.fail`: ssh unreachable, no
# device). The dock restarts a stream whose frames and `hb` have both been still for 10 s.
# Remote stop: a pid is kept in ~/.ng-emu-<folder name>.pid on the lease machine and killed (only that pid) on stop:
# scrcpy.sh's own (it then ends the server on the device and removes its forward, by the pid and port it recorded),
# or adb's for screenrecord (the device's screenrecord ends with it).
# Linux only (setsid in the dock, GNU stat here).
# The dock's folder is hidden (.frames): the app reloads a mod when a file in it is saved, but not a hidden one.
dir=$1 serial=$2 via=$3 adb=$4 size=$5 fps=${6:-0}
[ -n "$size" ] || exit 2
case $fps in *[!0-9]*) exit 2;; esac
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
# Last pictures (main.js stopStream) of docks that went without removing them: older than a day.
for o in ../last-*.jpg; do
  a=$(stat -c %Y "$o" 2>/dev/null) && [ $((now - a)) -gt 86400 ] && rm -f "$o"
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
  if [ "$via" != - ]; then # the remote side goes too: the recorded pids only, never by name
    # ~/.ng-emu-<tag>.pid: screenrecord's adb; ~/.ng-emu-<tag>-<n>.pid: each scrcpy.sh attempt's own shell. A pid is
    # killed only while its command line is still ours (a pid left in a stale file may belong to something else now).
    ssh -o BatchMode=yes -o ConnectTimeout=3 "$via" "sh -c 'for f in ~/.ng-emu-$tag.pid ~/.ng-emu-$tag-*.pid; do p=\$(cat \$f 2>/dev/null) && grep -aqE \"nightglass-emu|screenrecord\" /proc/\$p/cmdline 2>/dev/null && kill \$p 2>/dev/null; rm -f \$f; done'" </dev/null >/dev/null 2>&1 &
  fi
  wait # ffmpeg may write one last frame as it goes
  if [ -e "$dir/error" ]; then rm -f "$dir"/f-*.jpg "$dir"/latest "$dir"/.latest "$dir"/pid # the dock reads `error`
  else cd / && rm -rf "$dir"; fi
  exit 0
}
trap stop EXIT INT TERM HUP

# scrcpy: the machine where adb runs needs scrcpy (its server jar and version) and python3; scrcpy.sh checks and
# exits 42 without them, and the stream goes on with screenrecord. scrcpy.sh and annexb.py go inline (base64), so
# nothing of ours is installed there.
src=scrcpy
[ "${NG_SOURCE:-}" = screenrecord ] && src=screenrecord
max=${size%x*}
[ "${size#*x}" -gt "$max" ] && max=${size#*x}
[ "$src" = scrcpy ] && { sb64=$(base64 -w0 "$here/scrcpy.sh") hb64=$(base64 -w0 "$here/annexb.py") || src=screenrecord; }

rec() {
  if [ "$src" = scrcpy ]; then
    if [ "$via" = - ]; then
      sh -c "$(echo "$sb64" | base64 -d)" ng "$tag" "$adb" "$serial" "$max" "$hb64" "$fps" </dev/null
    else
      ssh -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 "$via" \
        "sh -c 'sh -c \"\$(echo $sb64 | base64 -d)\" ng $tag $adb $serial $max $hb64 $fps'" </dev/null
    fi
    r=$?
    [ "$r" = 42 ] && { src=screenrecord; return 0; } # no scrcpy or python3 where adb runs
    return "$r"
  fi
  if [ "$via" = - ]; then
    "$adb" -s "$serial" exec-out screenrecord --output-format=h264 --size "$size" --bit-rate 3000000 - </dev/null
  else
    # The pid file holds adb's pid: killing it ends the device's screenrecord.
    ssh -o BatchMode=yes -o ConnectTimeout=5 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 "$via" \
      "sh -c '$adb -s $serial exec-out screenrecord --output-format=h264 --size $size --bit-rate 3000000 - & echo \$! > ~/.ng-emu-$tag.pid; wait'" </dev/null
  fi
}
# Decode on one thread, low delay, with no probing: frame threads, reordering and probing each hold frames back.
# Scaled to the size asked: scrcpy's frames change size when the device turns (until the dock restarts the stream the
# other way round), and the JPEG encoder can't.
# When ffmpeg ends (it died, or was killed), `ffmpeg.done` appears and the loop below stops everything: no ssh
# session is opened again for a stream nothing reads.
# Three failures of a recording session in a row: the reason goes to `error` and it all stops. screenrecord: a session
# that ends with an error within NG_QUICK_S (10 s) of starting (ssh unreachable, no device). scrcpy: any session that
# ends with an error, however long it took: annexb.py exits 0 only once a whole frame went out, so a server that never
# sends one (it times out after 20 s) counts too.
quick=${NG_QUICK_S:-10}
( nf=0
  while :; do
    was=$src s=$(date +%s); rec 2>>rec.err; r=$?
    q=; [ $(($(date +%s) - s)) -lt "$quick" ] && q=1
    # rec.fail (the heartbeat pauses) only for a quick screenrecord failure. A scrcpy failure never pauses it: a mix of
    # quick and slow (20 s) failures would otherwise let the dock restart the stream (and its count) before the third
    # failure has written `error`.
    if [ "$r" -ne 0 ] && { [ "$was" = scrcpy ] || [ -n "$q" ]; }; then
      [ -n "$q" ] && [ "$was" != scrcpy ] && : > rec.fail; nf=$((nf + 1))
    else nf=0; fi
    if [ "$nf" -ge 3 ]; then
      last=; [ -s rec.err ] && while IFS= read -r l; do [ -n "$l" ] && last=$l; done < rec.err
      echo "Screen recording failed${last:+: $last}" > error
      exit 0
    fi
    sleep 0.5
  done ) 2>/dev/null |
  { ffmpeg -nostdin -loglevel fatal -threads 1 -flags low_delay -probesize 32 -analyzeduration 0 -f h264 -i - \
    -vf "scale=${size%x*}:${size#*x}" -pix_fmt yuvj420p -q:v 6 -atomic_writing 1 f-%d.jpg 2>ffmpeg.log; : > ffmpeg.done; } &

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
