#!/bin/bash
# stability soak: PVE CLI calls + zstd round-trips + all-core load
log=/root/stab.log; : > $log
stress-ng --cpu 24 --cpu-method matrixprod --vm 4 --vm-bytes 60% --vm-method all --verify -t 900s --metrics-brief >> /root/stress.log 2>&1 &
head -c 2G /dev/urandom > /root/rand.bin; ref=$(sha256sum < /root/rand.bin)
end=$((SECONDS+900)); i=0; bad=0
while [ $SECONDS -lt $end ]; do
  i=$((i+1))
  pvesm status >/dev/null 2>&1 || { bad=$((bad+1)); echo "$(date +%T) pvesm fail #$i" >> $log; }
  qm config 200 >/dev/null 2>&1 || { bad=$((bad+1)); echo "$(date +%T) qm fail #$i" >> $log; }
  if [ $((i % 10)) -eq 0 ]; then
    s=$(zstd -q -T8 -c /root/rand.bin | zstd -q -d -c | sha256sum)
    [ "$s" = "$ref" ] || { bad=$((bad+1)); echo "$(date +%T) zstd MISMATCH #$i" >> $log; }
  fi
  echo "$(date +%T) iter=$i bad=$bad" > /root/stab.status
done
wait; echo "DONE iter=$i bad=$bad" >> $log; rm -f /root/rand.bin
