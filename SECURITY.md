# Security policy

## Supported versions

Security fixes go into the latest release. Please update to it before reporting an issue.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Report it privately through
GitHub: [open a security advisory](https://github.com/KhanAmaan55/pigeon/security/advisories/new).

Include what you found, how to reproduce it, and the impact you expect. You will get an
acknowledgement within a few days, and we will keep you informed while a fix is prepared.
Please give us reasonable time to release a fix before disclosing the issue publicly.

## What Pigeon stores

Pigeon has no servers and sends no telemetry. It only sends the requests you send. Secret
variable values are kept out of project files: the desktop app stores them in the operating
system's keychain, and the web app in the browser's IndexedDB (not encrypted; the app warns
about this).
