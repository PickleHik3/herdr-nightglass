# nightglass-emu: flush.py in Perl, for machines without python3 (stream.sh tries python3, then perl, then cat).
# Passes adb's h264 through and adds an access unit delimiter whenever the stream goes quiet for 40 ms, so ffmpeg
# ends the last frame of a screen change at once instead of when the next change starts.
use strict;
use IO::Select;
binmode STDIN;
binmode STDOUT;
my $aud = "\x00\x00\x00\x01\x09\xf0";
my $in = IO::Select->new(\*STDIN);
my $pending = 0;
while (1) {
  if ($in->can_read(0.04)) {
    my $n = sysread(STDIN, my $chunk, 65536);
    last unless $n;
    syswrite(STDOUT, $chunk) // last;
    $pending = 1;
  } elsif ($pending) {
    syswrite(STDOUT, $aud) // last;
    $pending = 0;
  }
}
