# Overtime Tracker

Internal overtime tracking system for logging, reviewing, and reporting out-of-hours work.

---

## Quick Start (Local Dev)

### Prerequisites
- Node.js 20+
- Docker & Docker Compose (for PostgreSQL)

### 1. Install dependencies

```bash
npm install
```

### 2. Start PostgreSQL

```bash
docker compose up db -d
```

### 3. Configure environment

```bash
cp .env.example .env
# .env is pre-configured for the local Docker database — no changes needed for local dev
```

### 4. Run database migrations and seed

```bash
npm run db:migrate    # Apply schema, creates prisma/migrations/
npm run db:seed       # Load employees and demo users
```

### 5. Start the app

```bash
npm run dev
```

Visit http://localhost:3000

---

## Demo Credentials

| Role     | Email                          | Password     |
|----------|--------------------------------|--------------|
| Manager  | manager@company.com            | manager123   |
| Admin    | admin@company.com              | admin123     |
| Employee | alice.johnson@company.com      | employee123  |
| Employee | bob.smith@company.com          | employee123  |

---

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── auth/[...nextauth]/   # NextAuth handler
│   │   ├── employees/            # GET employees list
│   │   ├── overtime/             # GET/POST entries
│   │   │   ├── [id]/             # GET/PATCH single entry
│   │   │   └── stats/            # GET KPI stats
│   │   └── export/               # CSV export
│   ├── dashboard/                # Manager dashboard
│   ├── login/                    # Login page
│   ├── submit/                   # Employee submission form
│   └── page.tsx                  # Root redirect
├── components/
│   └── NavBar.tsx
├── lib/
│   ├── auth.ts                   # NextAuth config
│   ├── prisma.ts                 # Prisma client singleton
│   ├── utils.ts                  # Helper functions
│   └── validations.ts            # Zod schemas
├── middleware.ts                 # Route auth middleware
└── types/
    └── next-auth.d.ts            # Session type extensions
prisma/
├── schema.prisma                 # Data model
└── seed.ts                       # Seed data
```

---

## Environment Variables

| Variable          | Description                               | Required |
|-------------------|-------------------------------------------|----------|
| `DATABASE_URL`    | PostgreSQL connection string              | Yes      |
| `NEXTAUTH_SECRET` | JWT signing secret (min 32 chars)         | Yes      |
| `NEXTAUTH_URL`    | Full app URL (e.g. https://overtime.co)   | Yes      |
| `NODE_ENV`        | `development` or `production`             | Yes      |

Generate a secure secret:
```bash
openssl rand -base64 32
```

---

## npm Scripts

| Script               | Description                             |
|----------------------|-----------------------------------------|
| `npm run dev`        | Start dev server                        |
| `npm run build`      | Build for production                    |
| `npm run start`      | Start production server                 |
| `npm run db:migrate` | Create and apply migrations             |
| `npm run db:deploy`  | Apply migrations (CI/production)        |
| `npm run db:seed`    | Load seed data                          |
| `npm run db:studio`  | Open Prisma Studio (visual DB browser)  |

---

## Adding Employees

Employees are stored in the `employees` table. Options to add staff:

1. **Edit `prisma/seed.ts`** — add to `EMPLOYEES` array, re-run `npm run db:seed`
2. **Prisma Studio** — `npm run db:studio` for a visual browser
3. **Direct SQL** — insert into the `employees` table

---

## AWS Deployment

See [`docs/aws-deployment.md`](docs/aws-deployment.md) for full instructions.

### Architecture Summary

```
Internet → CloudFront (WAF) → ALB → ECS Fargate (Next.js)
                                          ↓
                                RDS PostgreSQL (Multi-AZ)

Supporting services: ECR, Secrets Manager, CloudWatch, VPC
```

---

## Security Notes

- All routes require authentication (enforced in `src/middleware.ts`)
- Managers (`MANAGER`, `ADMIN`) see all data; employees see only their own
- Input validated with Zod on client and server
- All DB queries via Prisma ORM (parameterized — SQL injection safe)
- Secrets via env vars / AWS Secrets Manager in production
- `NEXTAUTH_SECRET` must be at least 32 characters in production

---

## Nice-to-Have Enhancements

- **Jira API integration** — validate ticket exists before submission
- **Email notifications** — notify manager on new submission (AWS SES)
- **Microsoft Entra ID / SSO** — NextAuth Azure AD provider
- **Approval workflow** — multi-step with email confirmations
- **Payroll export** — CSV matching payroll system schema
- **Audit log** — append-only table tracking all status changes
- **Team reporting** — break down hours by team/department
- **Admin UI** — manage employees, users, and roles from browser
- **Cost attribution** — tag overtime by Jira project
