# Cyclone Relief Camp Management System

**Mini Project-I | BTS38101 | Group 10 | Brainware University | Session 2026–2027**

A full-stack web application based on the project report. It uses the exact technology stack listed in the report: **HTML, CSS, JavaScript, Node.js, Express.js and MySQL**.

## Included modules

- **Admin:** secure login, create camps and user accounts, activate/deactivate accounts.
- **Registration:** register families, record member names, assign camp and beds, priority tags, search by family name/ID/phone.
- **Camp capacity:** live bed usage and capacity validation (prevents over-allocation).
- **Inventory:** camp-wise stock, stock adjustments and low-stock alerts.
- **Distribution:** issue relief items to families, verify the family and stock belong to the same camp, deduct stock transactionally and record who/when.
- **Health:** resident medical notes, check-up date and treatment records.
- **Volunteers:** duty role, shift, camp assignment and daily attendance.
- **Reports:** occupancy, distribution totals, activity history and print view.
- **Role-based permissions:** admin, staff and volunteer.

## Requirements

- Node.js 20 or newer
- MySQL 8.0 or newer
- npm

## Run locally

1. Install MySQL and create a database/schema by running `sql/schema.sql` in MySQL Workbench or the MySQL command line.
2. Copy `.env.example` to `.env` and fill in your MySQL username/password. Set a long random `JWT_SECRET` and a new admin password.
3. Install packages: `npm install`
4. Start: `npm start`
5. Open `http://localhost:3000`

The first server start creates the initial admin account using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env` if that email does not already exist. Change the default values before use. The app never stores records in the browser's local storage; all application records are stored in MySQL on the server.

## Default local setup

If you keep the values from `.env.example`, the initial login is:

- Email: `admin@cyclonerelief.local`
- Password: `ChangeMe123!`

**Change this password and the JWT secret before any public deployment.** Do not publish `.env` or real resident/patient data in GitHub.

## Deploy so it opens from a WhatsApp link

The ZIP is the complete source project, not a hosted website. To get a public URL, deploy the Node service and MySQL database to an internet hosting provider that supports persistent MySQL. A practical setup is a Node.js web service (for example Render or Railway) plus a managed MySQL database (for example Railway or another MySQL provider).

1. Create a managed MySQL 8 database and import `sql/schema.sql`.
2. Push this project to a **private** GitHub repository (do not upload `.env`).
3. Create a Node.js web service from that repository. Build command: `npm install`; start command: `npm start`.
4. Set the environment variables from `.env.example` in the hosting dashboard. Use the database host, port, database, user and password supplied by your MySQL host. Set a strong random `JWT_SECRET`, and a unique `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
5. Deploy and wait for the service health endpoint `/api/health` to return `{ "ok": true }`.
6. Open the generated HTTPS website URL and sign in. Send that URL to your teacher on WhatsApp.

**Important:** GitHub Pages alone cannot host this project because it runs an Express backend and requires MySQL. The deployed web service must stay online, and its MySQL database must be persistent. Free hosting plans may sleep or have usage limits. Keep database credentials private and use sample/demo data for a class presentation.

## API overview

- `POST /api/auth/login`, `GET /api/auth/me`
- `GET/POST/PUT /api/camps`
- `GET/POST /api/families`, `GET /api/persons`
- `GET/POST/PATCH /api/inventory`
- `GET/POST /api/distributions`
- `GET/POST /api/health-records`
- `GET/POST /api/volunteers`, `POST /api/volunteers/:id/attendance`
- `GET/POST /api/users`, `PATCH /api/users/:id/status`
- `GET /api/dashboard`, `GET /api/reports/summary`

All application endpoints except login and health check require a bearer token. Passwords are hashed with bcrypt; JWT sessions expire after 12 hours; database operations use parameterized queries. This is an academic project baseline, not a certified emergency-response system. Before real-world deployment, add HTTPS-only security headers/CSP, rate limiting, password reset, backups, audit retention policy, stronger input validation and privacy/legal review.
