-- Floor planner: floors with their plan as one JSON document, plan history, My furniture and room layouts.
-- JSON columns are validated by the zod schemas in src/shared/plan.ts before they're written.

CREATE TABLE floors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  plan_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Earlier versions of each floor's plan, so a bad edit can be restored. The API keeps the last 50 per floor.
CREATE TABLE floor_plan_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  floor_id INTEGER NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  plan_json TEXT NOT NULL,
  updated_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (floor_id, version)
);

-- A room with a floor appears on that floor's plan.
ALTER TABLE rooms ADD COLUMN floor_id INTEGER REFERENCES floors(id) ON DELETE SET NULL;

CREATE TABLE furniture_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  style TEXT,
  w REAL NOT NULL CHECK (w > 0),
  d REAL NOT NULL CHECK (d > 0),
  h REAL NOT NULL CHECK (h > 0),
  color TEXT NOT NULL,
  params_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'considering' CHECK (status IN ('own', 'considering')),
  owner_person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  url TEXT NOT NULL DEFAULT '',
  price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE layouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  owner_person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  placements_json TEXT NOT NULL DEFAULT '[]',
  closed_doors_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- At most one active layout per room: the one the planner opens and autosaves.
CREATE UNIQUE INDEX layouts_one_active ON layouts(room_id) WHERE is_active = 1;
CREATE INDEX layouts_room_id ON layouts(room_id);
