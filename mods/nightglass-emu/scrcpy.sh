#!/bin/sh
# nightglass-emu: one session of a device's screen as H.264 on stdout, with a delimiter after each frame (annexb.py),
# from scrcpy's server. Run by stream.sh on the machine where adb is (the lease machine, inline over ssh, or this one).
#   sh -c "<this script>" ng <tag> <adb> <serial> <max size> <annexb.py, base64>
# It uses this machine's scrcpy: its server jar (SCRCPY_SERVER_PATH, else /usr/share/scrcpy/scrcpy-server or
# /usr/local/share/scrcpy/scrcpy-server) and `scrcpy --version` (the server runs only with its exact version).
# The jar is pushed to the device for this session only, the server started with app_process, its socket forwarded
# to a free local port (`adb forward tcp:0`), and annexb.py reads it. Exit 42 at once without python3, the jar or the
# version (stream.sh then uses screenrecord).
# Pids: this script's own pid goes to ~/.ng-emu-<tag>.pid (stream.sh's stop kills that pid only, never by name); it
# records the adb shell's pid, the server's pid on the device and the forward, and removes exactly those when it ends,
# by TERM or when annexb.py exits for any reason. annexb.py ends a session after 3 minutes, so a session whose ssh link
# dropped (stream.sh's stop can't reach this machine then) still ends, and its server and forward go with it.
tag=$1 adb=$2 serial=$3 max=$4 hb64=$5
command -v python3 >/dev/null 2>&1 || exit 42
jar=
for j in "${SCRCPY_SERVER_PATH:-}" /usr/share/scrcpy/scrcpy-server /usr/local/share/scrcpy/scrcpy-server; do
  [ -n "$j" ] && [ -s "$j" ] && { jar=$j; break; }
done
ver=$(scrcpy --version 2>/dev/null | sed -n '1s/^scrcpy \([0-9][0-9.]*\).*/\1/p')
[ -n "$jar" ] && [ -n "$ver" ] || exit 42
# annexb.py reads the protocol of scrcpy 4.0 and later (a session header after the codec id); 3.x and older send the
# size there instead and flag config packets with another bit: those get screenrecord, before any byte goes out.
[ "${ver%%.*}" -ge 4 ] 2>/dev/null || exit 42
pf=$HOME/.ng-emu-$tag.pid of=$HOME/.ng-emu-$tag.out
dev=/data/local/tmp/ng-scrcpy-$tag.jar
port= sp= pp= done=
echo $$ > "$pf"
cleanup() {
  [ -n "$done" ] && return
  done=1
  trap '' TERM INT HUP
  [ -n "$pp" ] && kill "$pp" 2>/dev/null
  dp=$(sed -n '1{/^[0-9][0-9]*$/p}' "$of" 2>/dev/null)
  [ -n "$dp" ] && "$adb" -s "$serial" shell "kill $dp" </dev/null >/dev/null 2>&1
  [ -n "$sp" ] && kill "$sp" 2>/dev/null
  [ -n "$port" ] && "$adb" -s "$serial" forward --remove "tcp:$port" </dev/null >/dev/null 2>&1
  "$adb" -s "$serial" shell "rm -f $dev" </dev/null >/dev/null 2>&1
  rm -f "$pf" "$of"
}
trap 'cleanup; exit 0' TERM INT HUP
trap cleanup EXIT
e=$("$adb" -s "$serial" push "$jar" "$dev" </dev/null 2>&1) || { echo "$e" | tail -n 1 >&2; exit 1; }
# A fresh session id (31 bits, hex): the server's socket is scrcpy_<scid>, so sessions never meet.
scid=$(od -An -N4 -tu4 /dev/urandom | tr -d ' \n')
scid=$(printf '%08x' $((scid % 2147483648)))
port=$("$adb" -s "$serial" forward tcp:0 "localabstract:scrcpy_$scid" </dev/null) || exit 1
port=$(echo "$port" | tr -dc 0-9)
[ -n "$port" ] || exit 1
# The shell's first line is its pid: `exec` makes it the server's.
"$adb" -s "$serial" shell "echo \$\$; export CLASSPATH=$dev; exec app_process / com.genymobile.scrcpy.Server $ver scid=$scid log_level=warn tunnel_forward=true audio=false control=false cleanup=false send_frame_meta=true max_size=$max video_bit_rate=3000000" </dev/null >"$of" &
sp=$!
python3 -u -c "$(echo "$hb64" | base64 -d)" "$port" &
pp=$!
wait "$pp"
r=$?
pp=
# Failed: the server's last word (it logs to the shell's output) goes to stream.sh's rec.err, for the dock's message.
[ "$r" -ne 0 ] && grep -v '^[0-9]*$' "$of" 2>/dev/null | tail -n 1 >&2
exit $r
