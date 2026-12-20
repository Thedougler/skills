#!/bin/bash
# first try
for h in $(cat hosts.txt); do
  curl -s -o /dev/null -w "%{http_code}" $h | grep -q 200 || echo "$h DOWN"
done
