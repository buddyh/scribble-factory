# Running it at home

Scribble Factory is built to run on one computer in the house and be used from
phones and tablets on the same network. These scripts set that up on a Mac. On
Linux, run `npm start` under systemd or any process manager instead.

> **There is no login.** Anyone who can reach the server can make pages (up to
> the spend caps), delete pages, print, and read the activity log, which holds
> every prompt. Keep it on a network you trust. Do not expose it to the public
> internet as it is.

## Start at login (macOS launchd)

```sh
npm run build
deploy/install-service.sh                 # installs and starts a LaunchAgent
deploy/install-service.sh --uninstall     # removes it
```

The agent starts at login and restarts after any exit. Logs go to `logs/`.
The label defaults to `lab.scribble-factory`; set `SERVICE_LABEL` to change it.
To rename an installed agent, run `--uninstall` with the old label first, or
two agents will fight over the port.

```sh
launchctl print gui/$(id -u)/lab.scribble-factory | head -20   # status
launchctl kickstart -k gui/$(id -u)/lab.scribble-factory       # restart
tail -f logs/scribble-factory.log                              # logs
```

Set `HOST=0.0.0.0` in `.env` so other devices can connect. Then set
`ALLOWED_HOSTS` to the names and addresses devices use to reach it (for example
`mymac.local,192.168.1.20`). That stops another website from reaching the app
through a family member's browser by pointing its own domain at your machine.

## Other devices on the home Wi-Fi

```sh
deploy/serve-lan.sh              # checks the firewall and prints the address to share
sudo deploy/serve-lan.sh --fix   # lets node through the macOS firewall
```

Over plain `http://` the browser hides the microphone, so voice input only
works on this machine (localhost) or over HTTPS.

## HTTPS for phones (Tailscale)

Browsers only allow the microphone on a secure origin. If the computer and the
phones are on the same [Tailscale](https://tailscale.com) network,
`tailscale serve` gives the app a trusted certificate with no CA to install:

```sh
deploy/publish-tailnet.sh                    # serves https://<machine>.<tailnet>.ts.net:8444
deploy/publish-tailnet.sh --https-port 8443  # pick another port
deploy/publish-tailnet.sh --off              # stop
```

Any other reverse proxy with a trusted certificate (Caddy, nginx) works too.

If `ALLOWED_HOSTS` is set, add the `*.ts.net` name or the proxy's host name
to it, or those requests get 403.

## Tablets

Add `/color` to the address to open the colouring screen. Pick a page from the
pile, then bucket-fill or paint it. The brush stays inside the lines, two
fingers zoom, and progress is saved on that device.
