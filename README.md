# Ride Booking System

A Spring Boot ride-booking backend and interactive Ride Console. Riders can request trips, discover nearby drivers on a map, and follow booking status. The backend uses Redis for driver locations, MySQL for persistent records, and gRPC to notify the companion [Uber Socket service](https://github.com/yuvraj-singh-7773/uber-socker-and-grpc).

## Architecture

```mermaid
flowchart LR
    UI[Ride Console] -->|REST| API[Ride Booking API]
    API --> DB[(MySQL)]
    API --> GEO[(Redis GEO)]
    API -->|gRPC notification| SOCKET[Uber Socket]
    SOCKET -->|STOMP / WebSocket| UI
    UI -->|STOMP acceptance| SOCKET
    SOCKET -->|gRPC acceptance| API
```

The API finds drivers with saved GPS locations within 10 km of the pickup when a booking includes pickup coordinates. The socket service publishes each notification to that driver's topic. A driver can accept from the console, which sends the acceptance back to the API over gRPC.

## Features

- Rider, driver, and booking REST endpoints
- Redis GEO storage and nearby-driver searches
- Booking status management and driver acceptance
- Interactive map with pickup, dropoff, route, and driver markers
- Rider, Driver, and Split Demo views with a REST/STOMP event drawer
- gRPC communication with the socket service

## Requirements

- JDK 21 and the included Gradle wrapper
- MySQL with a database named `uber`
- Redis on port `6379`
- The [Uber Socket service](https://github.com/yuvraj-singh-7773/uber-socker-and-grpc) for live notifications and acceptance

## Run locally

1. Start MySQL and Redis. Create the database if needed.

```sql
CREATE DATABASE IF NOT EXISTS uber;
```

2. Configure your MySQL connection through environment variables or local Spring configuration. The default JDBC URL is `jdbc:mysql://localhost:3306/uber`. Keep credentials out of commits.

| Environment variable | Purpose |
| --- | --- |
| `SPRING_DATASOURCE_URL` | MySQL JDBC URL |
| `SPRING_DATASOURCE_USERNAME` | MySQL user |
| `SPRING_DATASOURCE_PASSWORD` | MySQL password |
| `SPRING_DATA_REDIS_HOST` | Redis host, default `localhost` |
| `SPRING_DATA_REDIS_PORT` | Redis port, default `6379` |

3. Start the socket service following its README. Then start this project from its root.

```bash
./gradlew bootRun
```

4. Open [http://localhost:8085](http://localhost:8085). Gradle generates the protobuf and gRPC Java classes during the build.

### Try a ride

1. In **Split Demo**, select or create a passenger and a driver.
2. Mark the driver **Online**, set GPS coordinates near the pickup, and select **Save GPS**.
3. Enter pickup and dropoff coordinates, then select **Find drivers** to inspect the search results.
4. Select **Request ride**. The selected available driver receives the request in **Incoming requests**.
5. Select **Accept ride** and watch the booking status update. Expand **Backend events** to inspect REST and STOMP activity.

The console subscribes to one selected driver at a time. Use separate browser tabs with different driver selections to observe multiple drivers. The UI search radius is configurable; booking dispatch currently uses a fixed 10 km radius. Saved GPS locations remain in Redis when a driver is marked unavailable.

## API overview

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/api/passengers` | List or create passengers |
| GET, PUT, DELETE | `/api/passengers/{id}` | Manage a passenger |
| GET, POST | `/api/drivers` | List or create drivers |
| GET, PUT, DELETE | `/api/drivers/{id}` | Manage a driver |
| GET | `/api/drivers/available` | List available drivers |
| POST | `/api/v1/location/driverLocation` | Save a driver's GPS location |
| POST | `/api/v1/location/nearbyDrivers` | Search by coordinates and radius in km |
| GET, POST | `/api/bookings` | List or create bookings |
| GET, PUT, DELETE | `/api/bookings/{id}` | Manage a booking |
| PATCH | `/api/bookings/{id}/status` | Update booking status |
| GET | `/api/bookings/passenger/{passengerId}` | List a passenger's bookings |
| GET | `/api/bookings/driver/{driverId}` | List a driver's bookings |

For example, save a GPS location using an existing driver ID.

```bash
curl -X POST http://localhost:8085/api/v1/location/driverLocation \
  -H 'Content-Type: application/json' \
  -d '{"driverId":"1","latitude":40.7132,"longitude":-74.0049}'
```

Search within 5 km of the default pickup.

```bash
curl -X POST http://localhost:8085/api/v1/location/nearbyDrivers \
  -H 'Content-Type: application/json' \
  -d '{"latitude":40.7128,"longitude":-74.0060,"radius":5}'
```

## Ports and configuration

| Service | Default |
| --- | --- |
| Ride API and console | `8085` |
| Socket HTTP / SockJS | `8082` |
| Ride API gRPC server | `9090` |
| Socket gRPC server | `9091` |
| MySQL | `3306` |
| Redis | `6379` |

The API's `grpc.client.host` and `grpc.client.port` point to the socket service. Its `grpc.server.port` must match the socket service's gRPC client settings. The console uses `static/js/config.js` for service addresses. Map tiles and road routing use OpenFreeMap and OSRM respectively, with a straight-line route fallback when routing is unavailable.

## Project layout

```text
src/main/java/com/example/Uber/
  controller/     REST endpoints
  service/        Booking, driver, passenger and location services
  repository/     Persistence interfaces
  entity/         JPA entities
  dto/            API request and response models
  client/         gRPC notification client
src/main/proto/   Shared gRPC contract
src/main/resources/static/  Ride Console assets
```

## Build

```bash
./gradlew compileJava
./gradlew build
```

The full build includes tests. Configure the required local services before running integration-dependent tests. If startup reports an address already in use, check the ports above for another running instance.

## Deploy on Render

The Dockerfile builds the Spring Boot jar and runs it with a
`-Xmx350m` heap limit. The `render.yaml` Blueprint selects the
`render-free,render-postgres` profiles and checks `/api/health`. Render supplies
`PORT`, which defaults to 8080 when absent. The hosted demo uses Neon PostgreSQL.

Configure these environment variables on the web service before deploying.

| Variable | Value |
| --- | --- |
| `DB_URL` | Reachable MySQL JDBC URL, such as `jdbc:mysql://host:3306/uber` |
| `DB_USERNAME`, `DB_PASSWORD` | MySQL credentials |
| `REDIS_URL` | Reachable Redis URL |
| `GRPC_CLIENT_HOST`, `GRPC_CLIENT_PORT` | Socket service gRPC address, port defaults to 9091 |
| `CONSOLE_SOCKET_URL` | Public HTTPS SockJS endpoint, such as `https://socket.example.com/ws-uber` |

Use a database dedicated to this application. The existing Hibernate
configuration updates the schema on startup. Do not commit credentials.
The companion socket service must also be deployed and configured to call
the API's gRPC server on port 9090. Both services need a network path to
each other's gRPC ports. Render free web services cannot receive private
network traffic, so the API needs a paid instance for this arrangement.

The Blueprint defaults to the free plan for initial setup. Free web services
spin down after 15 minutes of inactivity. Health checks monitor readiness
and do not prevent idle spin-down. Use a paid web plan for an always-on
service. See [Render's free-plan limits](https://render.com/docs/free).

For local MySQL access, set `DB_USERNAME` and `DB_PASSWORD` in your
environment if the defaults do not match your installation.

### Render free demo

The `render-free` profile runs the console WebSocket broker and both gRPC endpoints inside the Spring Boot service. The browser uses the same origin for REST and WebSocket traffic. The separate socket repository remains available for local two-service runs.

For a zero-cost demo, use the Render Free web service and Free Key Value instance. Supply a reachable MySQL database or a MySQL-compatible service such as a [TiDB Cloud Starter](https://docs.pingcap.com/tidbcloud/create-tidb-cluster-serverless/) instance with its spending limit set to zero. Create a database named `ride_booking` and set these environment variables in Render.

- `SPRING_PROFILES_ACTIVE=render-free`
- `DB_URL=jdbc:mysql://HOST:PORT/ride_booking?sslMode=VERIFY_IDENTITY`
- `DB_USERNAME` and `DB_PASSWORD` to the database credentials
- `REDIS_URL` to the internal URL of `ride-booking-geo`

Remove any old `CONSOLE_SOCKET_URL` setting so the browser connects to the embedded broker. Keep credentials in Render's environment settings. Use the database provider's TLS instructions if its CA requires additional trust configuration.

Free Render web services sleep after inactivity and share the workspace's free instance-hour allowance. Free Key Value data can be lost on restart. TiDB is MySQL-compatible and has its own quotas. See the [Render free limits](https://render.com/docs/free) and [TiDB spending limits](https://docs.pingcap.com/tidbcloud/manage-serverless-spend-limit/).

#### Hosted Neon PostgreSQL

The hosted demo uses the `render-free,render-postgres` profiles and a Neon Free
PostgreSQL project. Local runs retain the existing MySQL configuration. Set
`DB_URL` to `jdbc:postgresql://NEON_HOST:5432/ride_booking?sslmode=require` and
set `DB_USERNAME` and `DB_PASSWORD` to the Neon role and password. These values
are supplied through Render's environment settings. Keep `REDIS_URL` configured.

### Render health monitoring

The public demo is at https://ride-booking-system-rcqq.onrender.com/ .
The application exposes `GET /api/health` for a lightweight process check.
`GET /actuator/health/readiness` also checks SQL and Redis in the
`render-free` profile. Neither endpoint exposes credentials.

The GitHub Actions workflow `.github/workflows/render-health.yml` checks
`/api/health` every five minutes. It also checks SQL and Redis readiness every
six hours and on manual runs. It runs outside the web service so it can reach
a sleeping instance. After merging it into the default branch, open **Actions
> Render health check > Run workflow** to run it immediately. Set the repository
Actions variable `RENDER_URL` to override the default public URL if needed.
A failed check appears as a failed workflow run. Check
`/actuator/health/readiness` manually to verify SQL and Redis. The lightweight
check avoids waking a sleeping external database on every monitor request.

Neon Free has monthly compute and transfer quotas and scales to zero after
inactivity. Monitor usage and keep independent backups. For migrations, export
with `pg_dump` and restore with `pg_restore`. Verify readiness and the booking
flow after switching databases. See [Neon plans](https://neon.com/docs/introduction/plans).

### Encrypted database backups

The `Back up Neon PostgreSQL` GitHub Actions workflow runs daily at 03:23 UTC
and retains encrypted artifacts for 30 days. It uses a read-only Neon role and
the `NEON_BACKUP_URL` and `BACKUP_PASSPHRASE` repository secrets. Check the
workflow results periodically because scheduled runs can be delayed or disabled
by GitHub. The recovery passphrase is also saved in macOS Keychain under
`ride-booking-system-backup-recovery`.

To recover, download an encrypted artifact from the workflow run. Install
`PyNaCl==1.6.2` in a Python environment and run
`python .github/scripts/backup_neon.py decrypt BACKUP.dump.enc RECOVERY.dump`.
Enter the recovery passphrase when prompted. Restore the resulting dump to a
new PostgreSQL database with `pg_restore --no-owner --no-acl`. Keep the
decrypted dump private and remove it when recovery is complete.

The Render Blueprint uses `/api/health` for its process check. If the service
was configured manually, change its Health Check Path in Render to `/api/health`
to avoid frequent SQL checks. A process check alone cannot detect a database
or Redis outage.

Driver positions are checkpointed to PostgreSQL at most once every 30 seconds
per driver. Redis retains the latest live position. If its geo key is lost,
the next location request restores the last checkpoints from PostgreSQL.

This is best-effort monitoring, not an uptime guarantee. GitHub may delay
scheduled runs and disables schedules in public repositories after 60 days
without repository activity. Standard GitHub-hosted runners are free for public
repositories. Private repository usage can incur charges.

Render Free web services share 750 instance hours per workspace per month and
sleep after 15 minutes without inbound traffic. Continuous checks consume
instance hours while the service is running. Other free web services share
the allowance. Render can suspend services when the allowance is exhausted.
Render Free Postgres expires after 30 days. Free Key Value can lose all data on
restart. A one-year, zero-cost, fully available deployment with durable data
cannot be guaranteed on these plans. Review usage in both provider dashboards.

See [Render free limits](https://render.com/docs/free),
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
and [scheduled workflow limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
