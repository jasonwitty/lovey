#!/usr/bin/env python3
"""Thermal log for lovey: one CSV row every 15 s in /var/log/lovey-thermal/<date>.csv.

Records what can explain a hang or crash after the move to the rack: CPU package and
hottest-core temps, package power (RAPL), thermal-throttle counters (deltas per row),
board/chipset/NVMe temps, fan and pump speeds and load. GPUs are passed through, so
the guest logs them itself (gpu-thermal-log in nixos/configuration.nix). Files older
than 30 days are deleted.
"""
import glob, os, time

OUT = "/var/log/lovey-thermal"
INTERVAL = 15
KEEP_DAYS = 30


def hwmon(name):
    for d in glob.glob("/sys/class/hwmon/hwmon*"):
        with open(f"{d}/name") as f:
            if f.read().strip() == name:
                return d
    return None


def rd(path, div=1):
    try:
        with open(path) as f:
            v = int(f.read()) / div
            return int(v) if div == 1 else v
    except (OSError, ValueError):
        return ""


def throttle_sum(kind):
    return sum(int(open(p).read()) for p in glob.glob(
        f"/sys/devices/system/cpu/cpu*/thermal_throttle/{kind}"))


CORE, NCT, NVME = hwmon("coretemp"), hwmon("nct6798"), hwmon("nvme")
RAPL = "/sys/class/powercap/intel-rapl:0/energy_uj"
FIELDS = ["time", "cpu_pkg_c", "cpu_core_max_c", "cpu_pkg_w", "core_throttle_n", "pkg_throttle_n",
          "pkg_throttle_ms", "systin_c", "cputin_c", "pch_c", "nvme_c",
          "fan2", "fan3", "fan4", "fan5", "aio_pump", "pump", "load1"]


def main():
    os.makedirs(OUT, exist_ok=True)
    last_e, last_t = rd(RAPL), time.time()
    last = {k: throttle_sum(k) for k in
            ("core_throttle_count", "package_throttle_count", "package_throttle_total_time_ms")}
    pkg_ms_one = "/sys/devices/system/cpu/cpu0/thermal_throttle/package_throttle_total_time_ms"
    last_pkg_ms = rd(pkg_ms_one)
    while True:
        time.sleep(INTERVAL)
        now = time.time()
        e = rd(RAPL)
        watts = round((e - last_e) / 1e6 / (now - last_t), 1) if e != "" and last_e != "" and e >= last_e else ""
        last_e, last_t = e, now
        cores = [rd(p, 1000) for p in glob.glob(f"{CORE}/temp*_input")]
        cur = {k: throttle_sum(k) for k in last}
        pkg_ms = rd(pkg_ms_one)
        row = [
            time.strftime("%Y-%m-%dT%H:%M:%S"),
            rd(f"{CORE}/temp1_input", 1000), max(c for c in cores if c != ""), watts,
            cur["core_throttle_count"] - last["core_throttle_count"],
            cur["package_throttle_count"] - last["package_throttle_count"],
            pkg_ms - last_pkg_ms if pkg_ms != "" and last_pkg_ms != "" else "",
            rd(f"{NCT}/temp1_input", 1000), rd(f"{NCT}/temp2_input", 1000),
            rd(f"{NCT}/temp11_input", 1000), rd(f"{NVME}/temp1_input", 1000),
            *(rd(f"{NCT}/fan{i}_input") for i in (2, 3, 4, 5, 6, 7)),
            round(os.getloadavg()[0], 2),
        ]
        last, last_pkg_ms = cur, pkg_ms
        path = f"{OUT}/{time.strftime('%Y-%m-%d')}.csv"
        new = not os.path.exists(path)
        with open(path, "a") as f:
            if new:
                f.write(",".join(FIELDS) + "\n")
                for old in glob.glob(f"{OUT}/*.csv"):
                    if now - os.path.getmtime(old) > KEEP_DAYS * 86400:
                        os.remove(old)
            f.write(",".join(str(v) for v in row) + "\n")


if __name__ == "__main__":
    main()
