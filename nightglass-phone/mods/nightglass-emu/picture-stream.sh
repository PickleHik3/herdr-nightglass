#!/bin/sh
# nightglass-emu: a view that is no Android device, as numbered pictures for the dock and the Board to show.
#   picture-stream.sh <dir> <command> <target> <WxH> <seconds between pictures>
# <command> comes from the person's views file (leases.js) and runs here as `sh -c <command> sh <target> <W> <H>`: it
# prints one JPEG or PNG and ends. <target> is what the agent asked to show (the lease's target=): only ever an
# argument, "$1", never part of the command. The same files as stream.sh, so the callers treat both alike: pid, alive, hb,
# f-<n>.jpg (also for a PNG: the app goes by the contents), latest and error. A picture like the last one is not a new one.
# Linux only, like stream.sh.
dir=$1 cmd=$2 what=$3 size=$4 every=${5:-1}
[ -n "$size" ] || exit 2
exec </dev/null >/dev/null 2>&1 # the caller's exec returns at once, never waiting on our pipes
mkdir -p "$dir" && cd "$dir" || exit 1
: > alive
# Folders and last pictures of streams that ended without cleaning up, as in stream.sh.
now=$(date +%s)
for o in ../*/; do
  a=$(stat -c %Y "$o/alive" 2>/dev/null || stat -c %Y "$o" 2>/dev/null || echo "$now")
  [ $((now - a)) -gt 60 ] && rm -rf "$o"
done
for o in ../last-*.jpg; do
  a=$(stat -c %Y "$o" 2>/dev/null) && [ $((now - a)) -gt 86400 ] && rm -f "$o"
done
rm -f error hb f-*.jpg latest .latest .new .last
echo $$ > pid

child=
stop() {
  trap '' TERM
  trap - EXIT INT HUP
  [ -n "$child" ] && kill "$child" 2>/dev/null # timeout, which passes it on to all the command started
  kill 0 2>/dev/null
  if [ -e "$dir/error" ]; then rm -f "$dir"/f-*.jpg "$dir"/latest "$dir"/.latest "$dir"/.new "$dir"/.last "$dir"/pid # the callers read `error`
  else cd / && rm -rf "$dir"; fi
  exit 0
}
trap stop EXIT INT TERM HUP
# The sign of life (`hb`) goes on through a slow command and a long pause, as the callers count 10 s without one as dead.
# In turn it looks whether anybody still wants the pictures: `alive` is the callers' sign.
beat() {
  while kill -0 $$; do
    t=$(date +%s); echo "$t" > .hb && mv -f .hb hb || exit
    a=$(stat -c %Y alive 2>/dev/null || echo 0)
    [ $((t - a)) -gt 15 ] && kill $$
    sleep 2
  done
}
beat & # ends with `kill 0` in stop
later() { "$@" & child=$!; wait "$child"; r=$?; child=; return "$r"; } # interruptible, unlike a plain command

n=0 bad=0
while :; do
  # A picture takes at most 8 s.
  later timeout -k 1 8 sh -c "$cmd" sh "$what" "${size%x*}" "${size#*x}" > .new 2> run.err; r=$?
  why=
  if [ "$r" = 124 ]; then why="took longer than 8 seconds"
  elif [ "$r" != 0 ]; then why=$(grep -v '^[[:space:]]*$' run.err | tail -1); why=${why:-"ended with code $r"}
  else case $(od -An -N4 -tx1 .new | tr -d ' \n') in
    ffd8ff*|89504e47) ;;
    *) why="printed no JPEG or PNG";;
  esac; fi
  if [ -n "$why" ]; then
    bad=$((bad + 1))
    [ "$bad" -ge 3 ] && { echo "No picture: $why" > error; exit 0; }
  else
    bad=0
    if ! cmp -s .new .last; then
      n=$((n + 1))
      cp .new .last && mv -f .new "f-$n.jpg" && echo "$n" > .latest && mv -f .latest latest
      rm -f "f-$((n - 30)).jpg"
    fi
  fi
  # After a failure sooner than a long `every`: the reason shows after the third.
  pause=$every; [ "$bad" -gt 0 ] && [ "${every%.*}" -gt 2 ] 2>/dev/null && pause=2
  later sleep "$pause"
done
