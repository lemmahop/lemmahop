# Security

Please report a weakness privately: **Security → Report a vulnerability** on GitHub. Do not open a public issue for it. Only the newest release and the current preview get repairs.

What matters most here:

- Lessons, imported courses and answers of an AI are **untrusted text**. They must never run as code in the app or reach files and commands. Lesson code runs apart from the app, see [coding tasks](docs/reference.md#coding-tasks).
- API keys and sign-ins belong in the system keyring. They must never appear in courses, backups, sync or reports.
- Updates are only installed with the signature of this project, see [releases](docs/releases.md).
