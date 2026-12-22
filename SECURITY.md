# Security

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private
reporting instead: the **Security** tab, then **Report a vulnerability**.
Include steps to reproduce and what an attacker could do. You should get a
reply within a week.

## What this app is built for

Scribble Factory is meant to run on a trusted home network. Some limits are by
design, and are not treated as vulnerabilities:

- There is no login. Anyone who can reach the server can make, delete and print
  pages, and read the activity log.
- `ALLOWED_HOSTS` is off unless set. Without it, the server answers to any
  Host header.
- Spend caps are kept in memory and reset when the server restarts.
- Content safety relies on the prompt rules and on each image provider's own
  filters. There is no local word filter.

Reports that matter most:

- an API key reaching a response, a log line or the browser;
- anything from a request reaching a shell command (printing uses `lp` and
  `lpstat` without a shell);
- reading or writing files outside `DATA_DIR`;
- a way past the spend caps.
