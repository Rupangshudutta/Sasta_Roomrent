# Sasta Room — Long-Term Room Rental Marketplace

Broker-free PGs, shared rooms, single rooms and flats for long-term stays in India. Owners list properties, Admin approves listings, Tenants send booking requests, Owners accept, and both sides connect directly.

## Stack

| Layer              | Tech                                                |
| ------------------ | --------------------------------------------------- |
| Frontend + Backend | Next.js 16, React, TypeScript, Tailwind CSS         |
| API                | Next.js Route Handlers + Server Actions             |
| Database           | Supabase PostgreSQL                                 |
| Auth               | Supabase Auth                                       |
| Storage            | Supabase Storage                                    |
| Payments           | Paysharp (UPI), Cashfree / Zoho Payments as backups |
| Deployment         | Cloudflare Workers (OpenNext adapter)               |
| DNS / Security     | Cloudflare                                          |
| Repository / CI    | GitHub + GitHub Actions                             |

## Repository Layout

```text
sasta-room/
├── app/
│   ├── page.tsx
│   ├── properties/
│   ├── property/[id]/
│   ├── login/
│   ├── register/
│   ├── dashboard/
│   ├── owner/
│   ├── admin/
│   └── api/
│       ├── properties/
│       ├── bookings/
│       ├── payments/
│       ├── reviews/
│       └── contact/
├── components/
├── lib/
│   ├── supabase/
│   ├── payments/
│   └── utils/
├── types/
├── public/
├── supabase/
│   ├── migrations/
│   └── seed.sql
├── .env.local
├── next.config.ts
└── package.json
```

## Brand Assets

The Sasta Room mark (a house with a rupee inside, brand red `#EE2E24`) is our own; nothing from the
Next.js/Vercel starter is shipped.

| File                             | Used for                                                   |
| -------------------------------- | ---------------------------------------------------------- |
| `app/icon.svg`                   | Source drawing; browser tab icon (Next.js file convention) |
| `app/favicon.ico`                | 16/32/48 px fallback icon, generated from `app/icon.svg`   |
| `app/apple-icon.png`             | 180 px iOS home-screen icon, generated from `app/icon.svg` |
| `components/brand/logo-mark.tsx` | Inline logo in the header, dashboard bar and footer        |

If you change the drawing, update `app/icon.svg` and `logo-mark.tsx` together, then regenerate the
`.ico` and `.png` from the SVG (e.g. with `sharp`, which is already installed).

## Core Flow

```text
Owner → Create Listing → Admin Approval → Publish
Tenant → Search → Property → Booking Request
Owner → Accept / Reject → Tenant Contact Shared
Payment → Paysharp / Cashfree / Zoho → status check with the gateway → Supabase
```

## Main Modules

```text
Authentication
Properties & Rooms
Search & Filters
Favorites
Booking Requests
Owner Dashboard
Tenant Dashboard
Admin Dashboard
Reviews
Notifications / Contact
Payments
```

## Security

Supabase Row Level Security controls access by role and ownership. Secrets stay in environment variables. Payment status is always confirmed server-side with the gateway's own API.

## Local Development

```bash
npm install
npm run dev        # next dev (Turbopack)
npm run preview    # OpenNext build, then serve it in the local Workers runtime (workerd)
```

Create `.env.local` with Supabase and payment gateway credentials (see `.env.example`). `npm run preview`
also reads `.dev.vars` (gitignored) for runtime values; put `NEXTJS_ENV=development` there.

## Deployment

```text
GitHub → Cloudflare Workers Builds → Worker `sasta-roomrent` (Next.js via @opennextjs/cloudflare)
                                        ↓
                                    Supabase
                                        ↓
                                    Paysharp / Cashfree / Zoho
```

`npm run build` is the OpenNext build (`.open-next/`); `npm run build:next` is the plain
`next build --webpack` it calls. `npm run deploy` builds and deploys with Wrangler. Config:
`wrangler.jsonc`, `open-next.config.ts`, `worker.ts` (adds the daily Cron Trigger). Operator steps
are in [`LAUNCH.md`](./LAUNCH.md).

Development and MVP infrastructure should remain on free tiers until usage requires upgrades.

## Product Direction

Build the MVP first: **search → listing → booking request → owner approval → direct connection**. Add advanced features such as maps, chat, subscriptions, recommendations and automated verification after the core flow is stable.

**Launch guide:** [`LAUNCH.md`](./LAUNCH.md)
