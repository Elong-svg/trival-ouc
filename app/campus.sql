CREATE TABLE IF NOT EXISTS schools (
  id integer PRIMARY KEY, name text NOT NULL, class_name text NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY, school integer NOT NULL REFERENCES schools,
  role text NOT NULL CHECK(role IN ('teacher','operations','parent','classroom')),
  name text NOT NULL, password_hash text, invite text UNIQUE
);
CREATE TABLE IF NOT EXISTS guardians (
  student text PRIMARY KEY REFERENCES accounts, guardian text NOT NULL REFERENCES accounts
);
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, account text NOT NULL REFERENCES accounts, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS courses (
  id serial PRIMARY KEY, school integer NOT NULL REFERENCES schools, teacher text NOT NULL REFERENCES accounts,
  title text NOT NULL, route text NOT NULL, day date NOT NULL, start_time text NOT NULL, task text NOT NULL,
  stage text NOT NULL CHECK(stage IN ('draft','review','returned','open','closed')), reason text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS entries (
  course integer REFERENCES courses, student text REFERENCES accounts,
  status text NOT NULL CHECK(status IN ('pending','approved','declined','present')),
  decision_by text REFERENCES accounts, decision_at timestamptz,
  attended_at timestamptz, work text, feedback text, PRIMARY KEY(course,student)
);
CREATE TABLE IF NOT EXISTS visits (
  course integer, student text, spot text, visited_at timestamptz DEFAULT now(),
  PRIMARY KEY(course,student,spot), FOREIGN KEY(course,student) REFERENCES entries
);
CREATE TABLE IF NOT EXISTS milestones (
  course integer, student text, spot text, task_no integer, recorded_at timestamptz DEFAULT now(),
  PRIMARY KEY(course,student,spot,task_no), FOREIGN KEY(course,student) REFERENCES entries
);
CREATE TABLE IF NOT EXISTS materials (
  id serial PRIMARY KEY, course integer NOT NULL REFERENCES courses,
  title text NOT NULL, body text NOT NULL, pdf text
);
CREATE TABLE IF NOT EXISTS incidents (
  id serial PRIMARY KEY, course integer NOT NULL REFERENCES courses, student text NOT NULL REFERENCES accounts,
  note text NOT NULL, state text DEFAULT 'new' CHECK(state IN ('new','accepted','resolved')),
  response text, created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS products (
  id serial PRIMARY KEY, school integer NOT NULL REFERENCES schools, title text NOT NULL,
  description text NOT NULL, price integer NOT NULL CHECK(price>0), stock integer NOT NULL CHECK(stock>=0),
  listed boolean NOT NULL DEFAULT false
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS artwork text;
CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY, product integer NOT NULL REFERENCES products, student text NOT NULL REFERENCES accounts,
  price integer NOT NULL CHECK(price>0), created timestamptz DEFAULT now(),
  state text NOT NULL CHECK(state IN ('requested','confirmed','paid','ready','done','cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_order ON orders(product,student) WHERE state NOT IN ('done','cancelled');
CREATE TABLE IF NOT EXISTS events (
  id serial PRIMARY KEY, school integer NOT NULL REFERENCES schools, actor text NOT NULL REFERENCES accounts,
  object_type text NOT NULL, object_id integer NOT NULL, label text NOT NULL, created timestamptz DEFAULT now()
);
