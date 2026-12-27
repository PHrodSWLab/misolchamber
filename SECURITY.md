# Security Headers & Hardening Guide — MISOL Chamber Orchestra

This project ships [`public/_headers`](./public/_headers) for Cloudflare Pages / Netlify out of the box. For other hosts, apply the equivalent headers below.

## Required Security Headers

- **`Content-Security-Policy`**:
  ```
  default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' data: blob: https://raw.githubusercontent.com https://smpldsnds.github.io https://gleitz.github.io; connect-src 'self' https://raw.githubusercontent.com https://smpldsnds.github.io https://gleitz.github.io https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests
  ```
  *(Note: `blob:` is required in `script-src`/`worker-src` for `smplr`'s `DattorroReverb` `AudioWorkletNode`. In production multi-file builds `script-src 'self' blob:` removes `'unsafe-inline'`.)*
- **`X-Content-Type-Options: nosniff`**
- **`X-Frame-Options: DENY`**
- **`Referrer-Policy: strict-origin-when-cross-origin`**
- **`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`**
- **`Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`**

## Nginx Snippet

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' data: blob: https://raw.githubusercontent.com https://smpldsnds.github.io https://gleitz.github.io; connect-src 'self' https://raw.githubusercontent.com https://smpldsnds.github.io https://gleitz.github.io https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
```

## Notes
- Dynamic template rendering escapes CMS/JSON strings via [`src/utils/safeHtml.js`](./src/utils/safeHtml.js).
- Contact drafts stay strictly local in browser memory and never transmit automatically.
- External fallback origins (`raw.githubusercontent.com`, `gleitz.github.io`) are only contacted if local `./audio/vsco/` files are unavailable.
