# Proxmox host (lovey, 192.168.1.53)

Proxmox VE 9.2.21 on Debian trixie, kernel 7.0.14-pve. Web UI at https://192.168.1.53:8006.
All files referenced here are in [`proxmox/`](../proxmox) at their real paths.

## BIOS

- **Memory: 5600 MT/s** (tuned after 2026-10-28; the BIOS settings that made it stable are still to be
  documented). At JEDEC defaults with 4 DIMMs, 5400 bootlooped and 5200 corrupted memory (see
  [changelog](changelog.md#2026-10-25-board-swap-and-4-dimm-instability)), so it ran at 4800 JEDEC until then.
  Soak any memory change with `systemd-run --unit=stab /root/stab.sh` before trusting it.
- CPU: Intel default profile, PL1 200 W / PL2 253 W. Set it in the BIOS; a RAPL limit set from Linux
  does not survive a reboot.
- VT-d on (needed for passthrough).

## Storage

| Device | Use |
|---|---|
| `sda` 250 GB | Proxmox only: VG `pve` (`root`, `swap`, plus an unused `data` thin pool that could be removed to grow root) |
| NVMe 2 TB | One GPT partition, VG `nvme` |
| ↳ LV `models` 900 GB XFS | `/mnt/models` (fstab, `noatime`), shared into VMs as virtiofs mapping `models` |
| ↳ thin pool `guests` 700 GB | Storage `nvme-thin` for VM disks |
| ↳ ~262 GB free | Left unallocated on purpose: neither XFS nor a thin pool can shrink |
| Gluster `gvolume0` | `odroid1:/gvolume0` at `/mnt/gluster`, storage `gluster` (dir, `is_mountpoint`) for ISOs and backups. PVE 9 dropped the native Gluster plugin, so it is a plain fuse mount |

Files: `etc/fstab`, `etc/pve/storage.cfg`, `etc/pve/mapping/directory.cfg`.

## GPU passthrough (VFIO)

- GRUB: `intel_iommu=on iommu=pt` (`etc/default/grub.cmdline`).
- `etc/modprobe.d/vfio.conf` binds `10de:2204` (3090) and `10de:1aef` (its HDMI audio) to vfio-pci,
  which covers both cards. nouveau is blacklisted (`blacklist-nouveau.conf`).
- The cards are alone in IOMMU groups 21 (`01:00`) and 22 (`02:00`) on the Z790 Hero.
- QEMU logs "PCI peer-to-peer transactions on BARs are not supported". That is expected: GPU-to-GPU
  traffic goes through host memory and NCCL falls back to SHM.

## VM 200 `llm-nixos`

[`etc/pve/qemu-server/200.conf`](../proxmox/etc/pve/qemu-server/200.conf):

- q35 / OVMF, `cpu: host`, 24 vCPU, `affinity: 0-23`: host threads 0–15 are the 8 P-cores with their
  hyperthread siblings (0/1, 2/3, …), 16–23 are 8 E-cores; E-cores 24–31 stay free for the host and LXCs.
  The set is shared by all vCPU threads (no 1:1 pinning), and the guest sees 24 single-thread cores.
  Core count barely matters for Strata: 8 to 24 vCPUs benchmark the same
  ([results](../benchmarks/standard/README.md#vcpu-layout-2026-10-30)). Changing `cores` needs a full stop and start;
  wait ~30 s between `qm shutdown 200` and `qm start 200`, or vfio reports `/dev/vfio/20` busy.
- 96 GB RAM (was 112 until 2026-10-30), balloon 0. Passthrough pins all guest RAM; 96 GB leaves ~25 GB for
  the host and the LXCs. IQ3_S uses ~57 GB plus page cache in the guest; benchmark unchanged at 96 GB.
- `hostpci0: 01:00`, `hostpci1: 02:00` (both `pcie=1`)
- 100 GB disk on `nvme-thin`, virtiofs `models`, qemu guest agent

## Network

`etc/network/interfaces`: `vmbr0` (static 192.168.1.53/24, gateway .1) sits on `bond0`, an active-backup
bond of the 10G card `nic2` (primary) and the onboard `eno2` (1G). The VM and every CT are on `vmbr0`, so
they all fail over with the host. `hwaddress` pins `vmbr0` to `eno2`'s MAC, so the router still sees the
same client. No switch config needed.

| | |
|---|---|
| 10G | Intel 82599 single-port SFP+ (`8086:1557`, `ixgbe`) at `06:00.0`, PCIe 2.0 x4 (x8 card in an x4 slot, ~16 Gb/s, enough for one port); 3 m passive DAC (`SFP-H10GB-CU3M`) to USW-Aggregation port 6 |
| 1G | Onboard Intel I226-V (`eno2`), links at 1G to USW 16 PoE port 11 |

```sh
cat /proc/net/bonding/bond0                              # active link, speeds, failure counts
echo eno2 > /sys/class/net/bond0/bonding/active_slave    # force the 1G link (test failover)
echo nic2 > /sys/class/net/bond0/bonding/active_slave    # back to 10G (also automatic: primary)
```

**Open issue (10-31): errors on the 10G cable.** The switch counts receive errors on port 6 (11,515 of
3.08 M packets, ~0.4%); lovey's own receive counters are clean. So frames from lovey arrive corrupted,
TCP retransmits ~0.4%, and lovey → workstation runs at only ~0.6 Gb/s. Workstation → lovey reaches
2.35 Gb/s (the workstation's 2.5G limit). Next: reseat both ends of the DAC, then try another DAC
(1 m, or Intel-coded) or SFP+ optics. Recheck the port's `rx_errors` in UniFi after each change.

Retested after reseating both ends (10-31): unchanged. During a 1 GB send, port 6's `rx_errors` rose by 2,021
while lovey retransmitted 2,027 segments, a one-for-one match, so the loss is all on that link. The desk-side
unmanaged switch can't affect it. With TSO off on `nic2`: the same (2,083 vs 2,095), so it's not an offload
bug. Left: another DAC, another switch port (5, 7 and 8 are free), or optics.

Gotcha: the Proxmox installer pins NIC names to MACs in `/usr/local/lib/systemd/network/50-pmx-nic*.link`.
The three files still there match the old Z690's MACs and are harmless (not copied here). On a board
swap, either re-pin before swapping or fix `vmbr0` from the local console.

## Fan control

The GPUs belong to the VM, so the BIOS can't see their temperature. `lovey-fans.service` runs
[`usr/local/bin/lovey-fans.py`](../proxmox/usr/local/bin/lovey-fans.py), which sets fan2–5 to
max(CPU curve, GPU curve) every 2 s.

| Header | What | Control |
|---|---|---|
| fan2–fan5 | Radiator fans, ~1700 rpm max | `lovey-fans` |
| fan6 | Fan-like, BIOS-pinned at 100%, probably the AIO_PUMP header | BIOS |
| fan7 | Pump, ~3180 rpm, ignores PWM | BIOS |

- Curves: CPU 50°C→30%, 70°C→50%, 85°C→100%; GPU 45°C→30%, 60°C→40%, 75°C→100%. EMA-smoothed,
  instant ramp-up, at most 2% down per tick.
- The guest's `gpu-temp-push` sends its hottest GPU temp as UDP to `192.168.1.53:7777`. Only packets
  from `192.168.1.67` count: **if the guest IP changes, update `GPU_SOURCE`**, otherwise the fans sit at 85%.
- Fail-safes (tested): feed stale >15 s while VM 200 runs → 85%; VM off → GPUs ignored; daemon stops
  or dies → pwm2–5 return to BIOS SmartFan (`pwm_enable=5`, also in `ExecStopPost`).
- The `nct6775` driver loads from `etc/modules-load.d/nct6775.conf`. Logs: `journalctl -u lovey-fans`
  (one line a minute).

## LXCs and firewall

Eight service containers (CT 211–218, 192.168.1.60–.66 and .68; 210 is the stopped old Open WebUI): Open WebUI, degoog + degoog-mcp, Kokoro,
Tika, the sandbox and its egress proxy, FlareSolverr. Details, gotchas and rollback: [services.md](services.md).
The datacenter firewall is enabled only so the sandbox's, proxy's and FlareSolverr's own rules apply; the host firewall is off
([`nodes/lovey/host.fw`](../proxmox/etc/pve/nodes/lovey/host.fw)) and nothing else is filtered.

## Thermal logging

`lovey-thermal-log.service` writes a CSV row every 15 s to `/var/log/lovey-thermal/<date>.csv` (CPU temps,
package watts, throttle events, board/chipset/NVMe temps, fans, pumps, load), kept 30 days; the guest logs
its GPUs the same way. `rasdaemon` records machine-check events. Started after the 10-30 oops and the move
from the bench to the rack. See [services.md](services.md#thermal-logging-after-the-move-to-the-rack).

## Crash capture

Left on from the Z690 debugging, harmless: `etc/sysctl.d/90-crash-capture.conf` (lockup → panic →
reboot after 10 s, dump to EFI pstore; `kernel.panic_on_oops=1`, so an oops reboots too) and `etc/systemd/journald.conf.d/90-sync.conf` (`SyncIntervalSec=15s`).

## Rebuild

1. Install Proxmox VE 9 on `sda`.
2. Repos: copy `etc/apt/sources.list.d/*` (enterprise disabled, pve-no-subscription on, Ceph over
   http because https failed the cert check), then `apt update && apt full-upgrade`.
3. NVMe: reformat to 4K LBA (`nvme format --lbaf=<4K index>`), one GPT partition, then
   ```
   pvcreate /dev/nvme0n1p1 && vgcreate nvme /dev/nvme0n1p1
   lvcreate -L 900G -n models nvme && mkfs.xfs /dev/nvme/models
   lvcreate -L 700G --thinpool guests nvme
   ```
   Copy `etc/fstab` lines, `etc/pve/storage.cfg` and `etc/pve/mapping/directory.cfg`.
4. VFIO: GRUB cmdline from `etc/default/grub.cmdline`, `update-grub`, copy `etc/modprobe.d/*`,
   `update-initramfs -u -k all`, reboot, check `lspci -nnk -s 01:00` shows `vfio-pci`.
5. Gluster: `apt install glusterfs-client`, fstab line, `mkdir -p /mnt/gluster/proxmox`.
6. Fans: copy `usr/local/bin/lovey-fans.py`, `etc/systemd/system/lovey-fans.service`,
   `etc/modules-load.d/nct6775.conf`, then `systemctl enable --now lovey-fans`.
7. Create VM 200 from `etc/pve/qemu-server/200.conf` (new disks on `nvme-thin`) and install NixOS:
   [nixos-guest.md](nixos-guest.md).
