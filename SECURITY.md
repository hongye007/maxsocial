# Security Policy

## Reporting a Vulnerability

We take security seriously. If you discover a security vulnerability in MaxSocial (such as authentication bypass, workspace isolation flaws, credential leakage, or command injection), please **do not** open a public GitHub issue.

Instead, please report it privately using **GitHub Security Advisories** ("Report a vulnerability" under the repository's **Security** tab), or contact the maintainers directly.

Please include:
- A clear description of the vulnerability and its potential impact.
- Steps to reproduce or a minimal proof of concept.
- Affected version / commit hash.

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

## Security Best Practices for Self-Hosting
- Replace all default secrets (`JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`) before exposing your instance to the internet.
- Run behind HTTPS (Caddy, Nginx, or Cloudflare Tunnel).
- Keep the optional local Runtime CLI paired only to trusted developer machines.
