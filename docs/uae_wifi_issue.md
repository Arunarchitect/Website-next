# UAE Wi-Fi Issue: No IPv4 + VS Code Remote-SSH Timeout

Date fixed: 2026-12-03
PC: Windows, Realtek 8852BE Wi-Fi 6 card (+ Realtek GbE port)
Server: Contabo VPS, Ubuntu 24.04, host `173.212.238.69`, user `deploy`

---

## Symptoms

- VS Code Remote-SSH: `OfflineError (The connection timed out)`
- Log showed it connecting to `website6` over IPv6 (`2a02:c207:2251:7594::1`) and timing out
- `ssh website` -> `ssh: connect to host 173.212.238.69 port 22: Unknown error`
- `ping 8.8.8.8` -> `PING: transmit failed. General failure.`
- `ipconfig` showed Wi-Fi on `169.254.x.x` (APIPA fallback) = no IPv4 from router
- IPv6 to Google worked, IPv6 to the VPS did not

## Root cause

The Wi-Fi adapter was not holding a usable IPv4 address. DHCP lease was obtained
then dropped right after (`ipconfig /renew` gave `192.168.1.x`, plain `ipconfig`
a second later showed none). Not the VPS, not SSH, not the router.

Likely suspects: Realtek Wi-Fi driver / network stack state, leftover McAfee VPN
adapter and filter drivers, ghost adapters (Wi-Fi 3, Wi-Fi 5).

`website6` was a separate problem: it points at the IPv6 address, which is
unreachable from this network. Use `website` (IPv4).

## What fixed it

1. Reset network stack (Admin PowerShell), then reboot:
   ```
   netsh winsock reset
   netsh int ip reset
   ipconfig /release
   ipconfig /renew
   ipconfig /flushdns
   ```
2. Removed McAfee (it had a VPN adapter, "useless software"). Windows Defender takes over.
3. DHCP still dropped the lease, so set a **static IP**:
   ```
   netsh interface ip set address name="Wi-Fi" static 192.168.1.200 255.255.255.0 192.168.1.1
   netsh interface ip set dns name="Wi-Fi" static 8.8.8.8
   netsh interface ip add dns name="Wi-Fi" 1.1.1.1 index=2
   ```
4. Verified: `ping 192.168.1.1` OK, `ping 8.8.8.8` OK, `ssh website` OK.

## SSH config (`C:\Users\intfo\.ssh\config`)

```ssh_config
Host website
    HostName 173.212.238.69
    User deploy

Host website6
    HostName 2a02:c207:2251:7594::1
    User deploy
```

Use `website` in VS Code. `website6` only works on networks with working IPv6 to the VPS.
To make `website6` work over IPv4 anyway, set its `HostName` to `173.212.238.69` and add `AddressFamily inet`.

---

## Quick diagnosis checklist (if it happens again)

Where to see VS Code logs: `Ctrl+Shift+P` -> **Remote-SSH: Show Log**
(or View -> Output -> pick **Remote - SSH**).

Run in order, stop at first failure:

| Step | Command | Meaning if it fails |
|------|---------|---------------------|
| 1 | `ipconfig` | `169.254.x.x` or no IPv4 on Wi-Fi = no IPv4 from router |
| 2 | `ping 192.168.1.1` | Can't reach router = Wi-Fi/local problem |
| 3 | `ping 8.8.8.8` | `General failure` = no valid IPv4 route on PC; `Request timed out` = router/ISP not forwarding |
| 4 | `ping -6 google.com` | Works = IPv6 fine, IPv4 is the issue |
| 5 | `ssh website` | Times out only here = VPS down or port 22 blocked |

Reading the errors:
- `General failure` on ping = Windows can't send at all (local: adapter, driver, stack, VPN)
- `Connection timed out` on ssh = packets leave but no answer (route, firewall, server down)
- `Unknown error` on ssh = blocked locally before reaching the server

## If it breaks again, try in this order

1. `ipconfig /renew` then `ipconfig`
2. Forget Wi-Fi network, reconnect
3. Restart router (unplug 30 s)
4. Phone hotspot test (works there = home router; fails there = PC)
5. Ethernet cable to the router (bypasses Wi-Fi driver)
6. Static IP (commands above)
7. Disable Wi-Fi power saving: Device Manager -> Realtek 8852BE -> Power Management -> untick "Allow the computer to turn off this device"; Power Options -> Wireless Adapter Settings -> Maximum Performance
8. Remove ghost adapters: Device Manager -> View -> Show hidden devices -> uninstall duplicate Realtek 8852BE entries (Wi-Fi 3, Wi-Fi 5, #3, #5)
9. Full reset: `netcfg -d`, reboot (or Settings -> Network & internet -> Advanced network settings -> Network reset)
10. Reinstall Realtek 8852BE driver (uninstall with "Attempt to remove the driver" ticked, reboot, install latest from PC/motherboard maker)

## Revert to DHCP (only if stable)

```
netsh interface ip set address name="Wi-Fi" dhcp
netsh interface ip set dns name="Wi-Fi" dhcp
```

Better: keep static and reserve `192.168.1.200` for this PC in router DHCP settings
to avoid conflicts.

---

## VPS to-do (from login banner)

- [ ] `sudo apt update && sudo apt upgrade` (69 updates, 1 security)
- [ ] `sudo reboot` (system restart required); first check Docker containers have `restart: unless-stopped`
- [ ] Disk at ~79% of 193 GB: `docker system df`, then `docker system prune` (review first)
- [ ] Set up SSH key login:
  ```
  ssh-keygen -t ed25519
  type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh website "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
  ```
  Add `IdentityFile ~/.ssh/id_ed25519` under `Host website`.
- [ ] After key login works: `PasswordAuthentication no` in `/etc/ssh/sshd_config`, `sudo systemctl restart ssh` (keep a second session open)

## If ssh to the VPS fails but the internet works

- Check the server is running in the Contabo control panel (use the VNC console)
- Check firewall: `sudo ufw status`, port 22 allowed
- Check ban: `sudo fail2ban-client status sshd`
- Check sshd: `sudo systemctl status ssh`