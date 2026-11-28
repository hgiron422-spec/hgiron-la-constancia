# La Constancia – Operaciones y ventas

App web (PWA) de La Constancia publicada en https://laconstanciafood.com/.
Frontend estático (HTML, CSS y módulos JavaScript) con datos en Supabase.

Este repositorio parte de una copia exacta de los archivos publicados en el sitio el 2026-11-28.

## Publicación

La app se sirve con un Cloudflare Worker llamado `la-constancia`, conectado a
`laconstanciafood.com` y `www.laconstanciafood.com` (cuenta de Cloudflare de Henry Giron).

1. Copiar los archivos de la app (sin `supabase/`, `tools/` ni `README.md`) a una carpeta.
2. `python3 tools/build-worker.py <carpeta> worker.js` genera un solo archivo con todo.
3. Subirlo: `PUT /accounts/<cuenta>/workers/scripts/la-constancia` (módulo `worker.js`).

Los cambios de la base de datos están en `supabase/migrations/` y ya se aplicaron en Supabase.
