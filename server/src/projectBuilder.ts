import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ProjectGeneratedFile, RealProjectState } from '../../shared/types.js';
import { buildZipBuffer, type ZipFileEntry } from './zipBuilder.js';

export interface ProjectEntityField {
  name: string;
  label: string;
  type: 'text' | 'number' | 'status';
}

export interface ProjectEntitySpec {
  key: string;
  singular: string;
  plural: string;
  fields: ProjectEntityField[];
  seeds: Array<Record<string, string | number>>;
}

export class RealProjectWorkspace {
  private readonly rootDir: string;

  constructor(baseDir?: string) {
    this.rootDir = baseDir ?? resolve(process.cwd(), 'workspace_outputs');
    mkdirSync(this.rootDir, { recursive: true });
  }

  public getRootDir(): string {
    return this.rootDir;
  }

  public getProjectDir(slug: string): string {
    const safeSlug = slug.replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
    const dir = join(this.rootDir, safeSlug);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  public writeProjectFile(
    project: RealProjectState,
    filename: string,
    content: string,
    authorId: string,
    stage: string
  ): ProjectGeneratedFile {
    const dir = this.getProjectDir(project.slug);
    const fullPath = join(dir, filename);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, 'utf-8');

    const entry: ProjectGeneratedFile = {
      filename,
      authorId,
      stage,
      sizeBytes: Buffer.byteLength(content, 'utf-8'),
      updatedAt: Date.now(),
    };

    const existingIdx = project.files.findIndex((f) => f.filename === filename);
    if (existingIdx >= 0) {
      project.files[existingIdx] = entry;
    } else {
      project.files.push(entry);
    }
    return entry;
  }

  public readProjectFile(slug: string, filename: string): string | null {
    const cleanRel = filename
      .replace(/\\/g, '/')
      .split('/')
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join('/');
    if (!cleanRel) return null;
    const fullPath = join(this.getProjectDir(slug), cleanRel);
    if (!existsSync(fullPath)) return null;
    return readFileSync(fullPath, 'utf-8');
  }

  public exportProjectZip(slug: string): Buffer | null {
    const dir = this.getProjectDir(slug);
    if (!existsSync(dir)) return null;
    const entries: ZipFileEntry[] = [];
    const walk = (current: string, prefix = '') => {
      for (const item of readdirSync(current)) {
        if (item === '.git' || item === 'node_modules' || item === '.venv' || item === '__pycache__') {
          continue;
        }
        const full = join(current, item);
        const rel = prefix ? `${prefix}/${item}` : item;
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full, rel);
        } else {
          entries.push({
            name: `${slug}/${rel}`,
            data: readFileSync(full),
          });
        }
      }
    };
    walk(dir);
    if (entries.length === 0) return null;
    return buildZipBuffer(entries);
  }

  public describeProjectEntity(title: string, description: string): ProjectEntitySpec {
    const text = `${title} ${description}`.toLowerCase();

    if (/(klinik|pasien|patient|dokter|reservasi|booking|appointment|antre|antrian)/.test(text)) {
      return {
        key: 'appointments',
        singular: 'Appointment',
        plural: 'Appointments',
        fields: [
          { name: 'patient', label: 'Patient Name', type: 'text' },
          { name: 'schedule', label: 'Schedule', type: 'text' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { patient: 'Ayu Pratama', schedule: 'Today 09:00', status: 'active' },
          { patient: 'Bima Santoso', schedule: 'Today 11:30', status: 'active' },
          { patient: 'Citra Lestari', schedule: 'Yesterday 15:00', status: 'done' },
        ],
      };
    }

    if (/(pos|kasir|cashier|toko|retail|warung|checkout|cart|kedai|cafe|kopi|produk|product|menu)/.test(text)) {
      return {
        key: 'products',
        singular: 'Product',
        plural: 'Products',
        fields: [
          { name: 'title', label: 'Product Name', type: 'text' },
          { name: 'price', label: 'Price', type: 'number' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'Espresso Double Shot', price: 28000, status: 'active' },
          { title: 'Matcha Oat Latte', price: 36000, status: 'active' },
          { title: 'Croissant Butter', price: 25000, status: 'active' },
        ],
      };
    }

    if (/(crm|lead|prospek|sales|pipeline|deal|pelanggan|customer)/.test(text)) {
      return {
        key: 'deals',
        singular: 'Deal',
        plural: 'Deals',
        fields: [
          { name: 'title', label: 'Deal Name', type: 'text' },
          { name: 'customer', label: 'Customer', type: 'text' },
          { name: 'value', label: 'Value', type: 'number' },
          { name: 'status', label: 'Stage', type: 'status' },
        ],
        seeds: [
          { title: 'Enterprise Annual Renewal', customer: 'Acme Corp', value: 48000000, status: 'active' },
          { title: 'Pilot Expansion', customer: 'Vertex Labs', value: 12500000, status: 'active' },
          { title: 'Onboarding Funnel', customer: 'Northstar FinTech', value: 7400000, status: 'done' },
        ],
      };
    }

    if (/(inventori|inventory|stok|gudang|warehouse)/.test(text)) {
      return {
        key: 'products',
        singular: 'Product',
        plural: 'Products',
        fields: [
          { name: 'title', label: 'SKU Name', type: 'text' },
          { name: 'stock', label: 'Stock', type: 'number' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'AVC-Starter Bundle', stock: 42, status: 'active' },
          { title: 'Sensor Kit Type A', stock: 12, status: 'active' },
          { title: 'Legacy Router Mount', stock: 0, status: 'done' },
        ],
      };
    }

    if (/(tiket|ticket|support|keluhan|helpdesk|bantuan)/.test(text)) {
      return {
        key: 'tickets',
        singular: 'Ticket',
        plural: 'Tickets',
        fields: [
          { name: 'title', label: 'Subject', type: 'text' },
          { name: 'customer', label: 'Customer', type: 'text' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'SSO metadata refresh timeout', customer: 'Acme Corp', status: 'active' },
          { title: 'Webhook retry backoff inquiry', customer: 'Vertex Labs', status: 'done' },
          { title: 'CSV export precision issue', customer: 'Northstar FinTech', status: 'active' },
        ],
      };
    }

    if (/(chatbot|chat|bot|asisten|faq|percakapan)/.test(text)) {
      return {
        key: 'messages',
        singular: 'Message',
        plural: 'Messages',
        fields: [
          { name: 'title', label: 'Message', type: 'text' },
          { name: 'persona', label: 'Persona', type: 'text' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'Halo, fitur apa saja yang tersedia?', persona: 'assistant', status: 'done' },
          { title: 'Berapa estimasi harga paket layanan?', persona: 'sales', status: 'done' },
          { title: 'Bagaimana integrasi ke WhatsApp?', persona: 'support', status: 'active' },
        ],
      };
    }

    if (/(kanban|task|tugas|sprint|proyek|project|portal|dashboard|klinik|booking)/.test(text)) {
      return {
        key: 'tasks',
        singular: 'Task',
        plural: 'Tasks',
        fields: [
          { name: 'title', label: 'Task Title', type: 'text' },
          { name: 'owner', label: 'Owner', type: 'text' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'Finalize directive scope', owner: 'CPO', status: 'done' },
          { title: 'Implement API contract', owner: 'Backend', status: 'active' },
          { title: 'Security review', owner: 'Security', status: 'active' },
        ],
      };
    }

    if (/(keuangan|finance|invoice|tagihan|billing|pembayaran|payment|order)/.test(text)) {
      return {
        key: 'invoices',
        singular: 'Invoice',
        plural: 'Invoices',
        fields: [
          { name: 'title', label: 'Invoice Number', type: 'text' },
          { name: 'amount', label: 'Amount', type: 'number' },
          { name: 'status', label: 'Status', type: 'status' },
        ],
        seeds: [
          { title: 'INV-2026-001', amount: 790000, status: 'done' },
          { title: 'INV-2026-002', amount: 2390000, status: 'active' },
          { title: 'INV-2026-003', amount: 1290000, status: 'active' },
        ],
      };
    }

    return {
      key: 'records',
      singular: 'Record',
      plural: 'Records',
      fields: [
        { name: 'title', label: 'Title', type: 'text' },
        { name: 'owner', label: 'Owner', type: 'text' },
        { name: 'status', label: 'Status', type: 'status' },
      ],
      seeds: [
        { title: `${title} — Core Module`, owner: 'Engineering', status: 'active' },
        { title: 'Operational Queue — Sample Record', owner: 'Operations', status: 'active' },
        { title: 'Quality Check — Sample Record', owner: 'QA', status: 'done' },
      ],
    };
  }

  private defaultEntitySpec(title = 'Project'): ProjectEntitySpec {
    return {
      key: 'records',
      singular: 'Record',
      plural: 'Records',
      fields: [
        { name: 'title', label: 'Title', type: 'text' },
        { name: 'owner', label: 'Owner', type: 'text' },
        { name: 'status', label: 'Status', type: 'status' },
      ],
      seeds: [
        { title: `${title} — Core Module`, owner: 'Engineering', status: 'active' },
        { title: 'Operational Queue — Sample Record', owner: 'Operations', status: 'active' },
        { title: 'Quality Check — Sample Record', owner: 'QA', status: 'done' },
      ],
    };
  }

  private getPrimaryEntityField(entity: ProjectEntitySpec): ProjectEntityField {
    return entity.fields.find((field) => field.type === 'text') ?? entity.fields[0];
  }

  private buildEntitySamplePayload(
    entity: ProjectEntitySpec,
    variant: 'store' | 'api'
  ): Record<string, string | number> {
    const primary = this.getPrimaryEntityField(entity);
    const payload: Record<string, string | number> = {};
    for (const field of entity.fields) {
      if (field.type === 'number') {
        if (field.name === 'stock') {
          payload[field.name] = variant === 'store' ? 15 : 25;
        } else {
          payload[field.name] = variant === 'store' ? 45000 : 120000;
        }
      } else if (field.type === 'status') {
        payload[field.name] = 'active';
      } else if (field.name === primary.name) {
        payload[field.name] =
          variant === 'store'
            ? `Persisted ${entity.singular} Record`
            : `Production ${entity.singular} Entry`;
      } else {
        payload[field.name] =
          variant === 'store' ? `Test ${field.label}` : `API ${field.label}`;
      }
    }
    return payload;
  }

  private escapeSqlLiteral(value: string): string {
    return value.replace(/'/g, "''");
  }

  public generateDatabaseSchemaSql(slug: string, entity?: ProjectEntitySpec): string {
    const spec = entity ?? this.defaultEntitySpec(slug);
    const columns = spec.fields
      .map((field) => {
        if (field.type === 'number') {
          return `  ${field.name} INTEGER NOT NULL DEFAULT 0`;
        }
        if (field.type === 'status') {
          return `  ${field.name} TEXT NOT NULL DEFAULT 'active'`;
        }
        return `  ${field.name} TEXT NOT NULL DEFAULT ''`;
      })
      .join(',\n');
    return `-- Database Schema generated by AI Database Engineer for ${slug}
CREATE TABLE IF NOT EXISTS ${spec.key} (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
${columns},
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  total INTEGER NOT NULL DEFAULT 0,
  line_items TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
`;
  }

  public writeRawProjectFile(slug: string, filename: string, content: string): void {
    const dir = this.getProjectDir(slug);
    const fullPath = join(dir, filename);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, 'utf-8');
  }

  public generatePostgresInitSql(slug: string, entity?: ProjectEntitySpec): string {
    const spec = entity ?? this.defaultEntitySpec(slug);
    const safeSlug = this.escapeSqlLiteral(slug);
    const pgColumns = spec.fields
      .map((field) => {
        if (field.type === 'number') {
          return `  ${field.name} INTEGER NOT NULL DEFAULT 0`;
        }
        if (field.type === 'status') {
          return `  ${field.name} TEXT NOT NULL DEFAULT 'active'`;
        }
        return `  ${field.name} TEXT NOT NULL DEFAULT ''`;
      })
      .join(',\n');
    const fieldNames = spec.fields.map((field) => field.name).join(', ');
    const valueRows = spec.seeds
      .map((seed) => {
        const vals = spec.fields.map((field) => {
          const raw = seed[field.name];
          if (field.type === 'number') {
            return String(Number.isFinite(Number(raw)) ? Math.round(Number(raw)) : 0);
          }
          const strVal = raw !== undefined && raw !== null ? String(raw) : field.type === 'status' ? 'active' : '';
          return `'${this.escapeSqlLiteral(strVal)}'`;
        });
        return `  (${vals.join(', ')})`;
      })
      .join(',\n');
    const entitySeedSql =
      spec.seeds.length > 0
        ? `INSERT INTO ${spec.key} (${fieldNames})
SELECT ${spec.fields.map((field) => `v.${field.name}`).join(', ')}
FROM (VALUES
${valueRows}
) AS v(${fieldNames})
WHERE NOT EXISTS (SELECT 1 FROM ${spec.key});\n\n`
        : '';

    return `-- Dummy PostgreSQL database generated by AI Database Engineer for ${slug}
CREATE TABLE IF NOT EXISTS ${spec.key} (
  id SERIAL PRIMARY KEY,
${pgColumns},
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

${entitySeedSql}CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  total_cents INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO customers (name, email)
VALUES
  ('Ayu Pratama', 'ayu@example.com'),
  ('Bima Santoso', 'bima@example.com'),
  ('Citra Lestari', 'citra@example.com')
ON CONFLICT (email) DO NOTHING;

INSERT INTO orders (customer_id, status, total_cents)
SELECT c.id, 'paid', 129000 FROM customers c
WHERE c.email = 'ayu@example.com'
  AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

INSERT INTO orders (customer_id, status, total_cents)
SELECT c.id, 'pending', 89000 FROM customers c
WHERE c.email = 'bima@example.com'
  AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

INSERT INTO order_items (order_id, sku, quantity, unit_price_cents)
SELECT o.id, 'AVC-STARTER', 1, 129000 FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE c.email = 'ayu@example.com'
  AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id);

INSERT INTO events (kind, payload)
VALUES ('project.seeded', jsonb_build_object('source', 'avc-dummy-db', 'slug', '${safeSlug}', 'entity', '${spec.key}'));
`;
  }

  public generateProjectEnvExample(): string {
    return `APP_PORT=3100
POSTGRES_DB=app
POSTGRES_USER=avc
POSTGRES_PASSWORD=change-me-in-production
DATABASE_URL=postgresql://avc:change-me-in-production@db:5432/app
REDIS_URL=redis://cache:6379
`;
  }

  public generateProjectEnv(password: string): string {
    return `APP_PORT=3100
POSTGRES_DB=app
POSTGRES_USER=avc
POSTGRES_PASSWORD=${password}
DATABASE_URL=postgresql://avc:${password}@db:5432/app
REDIS_URL=redis://cache:6379
`;
  }

  public generateProjectGitignore(): string {
    return `node_modules
dist
.env
.env.local
*.log
.venv
__pycache__
`;
  }

  public generateProxyConfigs(
    slug: string,
    domain: string,
    hostPort = 3100
  ): { caddyfile: string; nginxConf: string } {
    const safeDomain = domain.replace(/[^a-zA-Z0-9.-]/g, '').toLowerCase() || `${slug}.avc.local`;
    const caddyfile = `# Generated by AI Virtual Company DevOps — Auto HTTPS via Let's Encrypt
${safeDomain} {
    encode gzip zstd
    reverse_proxy 127.0.0.1:${hostPort} {
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
`;

    const nginxConf = `# Generated by AI Virtual Company DevOps — Nginx SSL Reverse Proxy
server {
    listen 80;
    server_name ${safeDomain};

    location / {
        proxy_pass http://127.0.0.1:${hostPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
`;
    return { caddyfile, nginxConf };
  }

  public generateCiWorkflowYaml(
    slug: string,
    techStack: 'nodejs' | 'python' = 'nodejs'
  ): string {
    if (techStack === 'python') {
      return `name: CI Verify & Docker Build (${slug})
on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]

jobs:
  verify-and-build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.12'
      - name: Syntax & Unit Tests
        run: |
          python -m py_compile src/server.py
          python -m unittest discover -s tests -p "*test*.py"
      - name: Build Docker Image
        run: docker build -t avc-client-${slug}:ci .
`;
    }

    return `name: CI Verify & Docker Build (${slug})
on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]

jobs:
  verify-and-build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Syntax & Integration Tests
        run: |
          node --check src/server.mjs
          node --test tests/*.test.mjs
      - name: Build Docker Image
        run: docker build -t avc-client-${slug}:ci .
`;
  }

  public generatePythonDockerfile(): string {
    return `FROM python:3.12-alpine
WORKDIR /app
ENV PORT=3000
ENV PYTHONUNBUFFERED=1

COPY . .

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \\
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3000/api/health')"

CMD ["python", "src/server.py"]
`;
  }

  public generateProjectDockerfile(): string {
    return `FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
COPY src ./src
COPY index.html styles.css app.js ./

RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \\
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.mjs"]
`;
  }

  public generateProjectCompose(slug: string, hostPort = 3100): string {
    return `# avc-services
services:
  app:
    build: .
    container_name: avc-${slug}
    ports:
      - "\${APP_PORT:-${hostPort}}:3000"
    environment:
      PORT: 3000
      NODE_ENV: production
      DATABASE_URL: postgresql://\${POSTGRES_USER:-avc}:\${POSTGRES_PASSWORD:-avc_dev_password}@db:5432/\${POSTGRES_DB:-app}
      REDIS_URL: redis://cache:6379
    depends_on:
      db:
        condition: service_healthy
      cache:
        condition: service_started
    restart: unless-stopped
    networks:
      - avc
  db:
    image: postgres:16-alpine
    container_name: avc-${slug}-db
    environment:
      POSTGRES_DB: \${POSTGRES_DB:-app}
      POSTGRES_USER: \${POSTGRES_USER:-avc}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-avc_dev_password}
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./db/init.sql:/docker-entrypoint-initdb.d/01-init.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \$\${POSTGRES_USER} -d \$\${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5
    restart: unless-stopped
    networks:
      - avc
  cache:
    image: redis:7-alpine
    container_name: avc-${slug}-cache
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - cache:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5
    restart: unless-stopped
    networks:
      - avc
volumes:
  pgdata:
  cache:
networks:
  avc:
`;
  }

  public generateProjectDockerignore(): string {
    return `node_modules
.git
*.log
.env
db
01-*.md
02-*.json
04-*.md
05-*.md
06-*.md
tests
`;
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
